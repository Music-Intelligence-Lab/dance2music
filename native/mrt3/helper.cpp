// Local MRT3 host. A separate process owns this MLX version, shader and state.
// IPC uses a uint32 LE byte count including the 'J' JSON or 'P' PCM tag.
#include "a2a_step.h"
#include <magentart/detail/autorelease_pool.h>
#include <nlohmann/json.hpp>
#include <array>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <cstdint>
#include <cstdlib>
#include <optional>
#include <poll.h>
#include <stdexcept>
#include <unistd.h>

namespace {
using Json = nlohmann::json;
using Clock = std::chrono::steady_clock;
using Arrays = std::vector<mx::array>;
using Step = std::function<Arrays(const Arrays&)>;
using Pool = magentart::detail::AutoreleasePool;
namespace a2a = hello_a2a;
constexpr int samples = a2a::kFrameSamples;
constexpr int rate = 48000;
constexpr int lookaheadMs = a2a::kContentLeadFrames * samples * 1000 / rate;

// Timestamp is the start of *input* on the browser's audio clock, in ms.
// Preserve the header verbatim. The receiver adds Google's content lead.
struct Packet {
    char magic[4];
    uint32_t session, generation, sequence;
    double timestamp;
    uint32_t sampleRate, frames;
    std::array<float, samples * 2> stereo;
};
static_assert(sizeof(Packet) == 32 + 1920 * 8);
static_assert(offsetof(Packet, timestamp) == 16);
static_assert(offsetof(Packet, stereo) == 32);

void readAll(void* bytes, size_t remaining) {
    auto dest = static_cast<char*>(bytes);
    while (remaining) {
        auto n = read(STDIN_FILENO, dest, remaining);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) std::_Exit(0);
        dest += n;
        remaining -= n;
    }
}

class Channel {
    int fd = dup(STDOUT_FILENO);

    void writeAll(const void* bytes, size_t remaining) const {
        auto src = static_cast<const char*>(bytes);
        while (remaining) {
            auto n = write(fd, src, remaining);
            if (n < 0 && errno == EINTR) continue;
            if (n <= 0) std::_Exit(0);
            src += n;
            remaining -= n;
        }
    }

public:
    const uint32_t session, generation;
    Channel(uint32_t session, uint32_t generation) : session(session), generation(generation) {
        // Upstream diagnostics must never interleave with binary packets.
        if (fd < 0 || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) std::_Exit(1);
    }

    void send(char tag, const void* bytes, uint32_t length) const {
        uint32_t size = length + 1;
        writeAll(&size, sizeof(size));
        writeAll(&tag, 1);
        writeAll(bytes, length);
    }

    void event(Json message) const {
        message["session"] = session;
        message["generation"] = generation;
        auto payload = message.dump();
        send('J', payload.data(), payload.size());
    }
};

Step loadFunction(const std::string& name) {
    auto fn = mx::import_function(name + ".mlxfn");
    return [fn](const Arrays& input) { return fn(input); };
}

class Stream {
    Step model, encoder;
    Arrays modelInitial, encoderInitial;
    Arrays modelState, encoderState;
    bool primed = false;

public:
    int role = 3;
    std::vector<int> style;

    explicit Stream(const std::string& root) {
        auto modelPath = root + "/models/mrt3_base/mrt3_base";
        auto encoderPath = root + "/resources/spectrostream/spectrostream_encoder_step";
        model = loadFunction(modelPath);
        encoder = mx::compile(loadFunction(encoderPath));
        modelInitial = a2a::load_state_arrays(modelPath + "_state.safetensors");
        encoderInitial = a2a::load_state_arrays(encoderPath + "_state.safetensors");
        if (modelInitial.empty() || encoderInitial.empty())
            throw std::runtime_error("Missing MRT3 streaming state");

        // Materialize the imported weights once before compiling, then warm
        // both functions without leaking warm-up audio into the session.
        Packet warm{};
        reset();
        process(warm);
        process(warm);
        model = mx::compile(model);
        reset();
        warm.stereo.fill(0);
        process(warm);
        process(warm);
        reset();
    }

    void reset() {
        modelState = modelInitial;
        encoderState = encoderInitial;
        primed = false;
    }

    void process(Packet& packet) {
        Pool pool;
        Arrays args{mx::array(packet.stereo.data(), {1, samples, 2}, mx::float32)};
        args.insert(args.end(), encoderState.begin(), encoderState.end());
        auto encoded = encoder(args);
        if (encoded.size() != encoderInitial.size() + 1 || encoded.front().size() < 8)
            throw std::runtime_error("Invalid SpectroStream output");
        encoderState.assign(encoded.begin() + 1, encoded.end());
        // The streaming encoder's first output is stale. As in the Python
        // reference, return one zero block without advancing the transformer.
        if (!primed) {
            mx::eval(encoderState);
            primed = true;
            packet.stereo.fill(0);
            return;
        }
        auto codes = mx::astype(mx::slice(mx::reshape(encoded[0], {-1}), {0}, {8}), mx::int32);
        mx::eval(codes);
        auto first = codes.data<int32_t>();
        // Pinned mrt3_base batch-1 signature: 12 style slots, 8 audio
        // tokens and one role. Match the Python reference's CFG defaults.
        auto cond = a2a::make_cond_input(style, {first, first + 8}, 12, 21, role);
        auto [audio, tokens, next] = a2a::run_step(
            model, cond, 1.f, 30, true, .9f, 3, 1.4f, .6f, 3.6f, {},
            false, 0.f, 0.f, 0.f, false, modelState);
        if (next.size() != modelInitial.size() || audio.size() != samples * 2)
            throw std::runtime_error("Invalid MRT3 model output");
        modelState = std::move(next);
        auto pcm = mx::astype(audio, mx::float32);
        Arrays pending{pcm, tokens};
        pending.insert(pending.end(), encoderState.begin(), encoderState.end());
        pending.insert(pending.end(), modelState.begin(), modelState.end());
        mx::eval(pending);
        auto data = pcm.data<float>();
        float scale = audio.dtype() == mx::int16 ? 1.f / 32768.f : 1.f;
        for (int i = 0; i < samples; ++i) {
            packet.stereo[2 * i] = data[i] * scale;
            packet.stereo[2 * i + 1] = data[i + samples] * scale;
        }
        for (float v : packet.stereo)
            if (!std::isfinite(v)) throw std::runtime_error("Non-finite MRT3 output");
    }
};

struct Edit {
    std::string style, role;
    int roleId;
    uint32_t revision;
};

// The detached upstream MusicCoCa worker encodes one text edit at a time.
// Coalesce edits while it runs. The last applied prompt stays in the model
// until both tokens and role for the requested revision are ready.
class Steering {
    magentart::core::MLXEngine engine;
    std::atomic<int> completed{0};
    std::string applied;
    std::optional<Edit> pending, encoding;

public:
    explicit Steering(const std::string& root) {
        if (!engine.init_assets((root + "/resources").c_str()))
            throw std::runtime_error("Failed to load MusicCoCa resources");
        engine.set_use_musiccoca_mapper(true);
        engine.set_prompt_completion_callback([this](int status) { completed = status; });
    }

    bool busy() const { return encoding.has_value(); }

    void request(const Json& command) {
        static const std::array<std::string, 8> roles{
            "auto", "bass", "drums", "other", "bass+drums", "bass+other",
            "drums+other", "bass+drums+other"};
        auto role = command.at("role").get<std::string>();
        auto style = command.at("style").get<std::string>();
        auto it = std::find(roles.begin(), roles.end(), role);
        if (it == roles.end() || style.empty() || style.size() > 1024)
            throw std::runtime_error("Invalid MRT3 role or style");
        pending = Edit{style, role, int(it - roles.begin()) - 1, command.at("revision")};
    }

    void update(Stream& stream, const Channel& channel) {
        if (encoding) {
            int status = completed.exchange(0);
            if (!status) return;
            engine.get_logs();
            if (status != 2 || engine.get_quantizer_status() != 2)
                throw std::runtime_error("MusicCoCa style encoding failed");
            if (!pending) pending = encoding;
            if (pending->style == encoding->style) {
                auto tokens = engine.get_musiccoca_tokens();
                if (tokens.size() < 6) throw std::runtime_error("Missing MusicCoCa tokens");
                stream.style.assign(tokens.begin(), tokens.begin() + 6);
                applied = encoding->style;
            }
            encoding.reset();
        }
        if (!pending) return;
        if (pending->style != applied) {
            encoding.swap(pending);
            engine.set_text_prompt(encoding->style);
            return;
        }
        stream.role = pending->roleId;
        channel.event({{"type", "steer"}, {"state", "ready"}, {"role", pending->role},
                       {"style", pending->style}, {"revision", pending->revision}});
        pending.reset();
    }
};

[[noreturn]] void run(const Channel& channel, const std::string& root) {
    Pool pool;
    channel.event({{"type", "status"}, {"state", "loading"}, {"message", "Loading MRT3 Base"}});
    // A detached MusicCoCa job can still be using the engine at shutdown.
    // Give it process lifetime and use _Exit on every exit path.
    auto& steering = *new Steering(root);
    Stream stream(root);
    channel.event({{"type", "status"}, {"state", "ready"}, {"model", "base"},
                   {"lookahead_ms", lookaheadMs}});
    std::optional<uint32_t> previous;
    int frames = 0;
    double busyMs = 0;
    for (;;) {
        steering.update(stream, channel);
        pollfd input{STDIN_FILENO, POLLIN, 0};
        auto result = poll(&input, 1, steering.busy() ? 5 : -1);
        if (result == 0 || (result < 0 && errno == EINTR)) continue;
        if (result < 0) throw std::runtime_error("MRT3 input pipe failed");
        uint32_t count;
        char tag;
        readAll(&count, sizeof(count));
        readAll(&tag, 1);
        if (tag == 'J' && count > 1 && count <= 16384) {
            std::string bytes(count - 1, '\0');
            readAll(bytes.data(), bytes.size());
            auto command = Json::parse(bytes);
            if (command.at("session") != channel.session ||
                command.at("generation") != channel.generation) continue;
            auto type = command.at("type");
            if (type == "stop") std::_Exit(0);
            if (type == "steer") steering.request(command);
            if (type == "reset-input") {
                stream.reset();
                previous.reset();
            }
            continue;
        }
        if (tag != 'P' || count != sizeof(Packet) + 1)
            throw std::runtime_error("Invalid MRT3 packet");
        Packet packet;
        readAll(&packet, sizeof(packet));
        if (std::memcmp(packet.magic, "D2M3", 4) || packet.session != channel.session ||
            packet.generation != channel.generation || packet.sampleRate != rate ||
            packet.frames != samples || !std::isfinite(packet.timestamp))
            throw std::runtime_error("Invalid MRT3 audio header");
        for (float v : packet.stereo)
            if (!std::isfinite(v)) throw std::runtime_error("Non-finite MRT3 input");
        if (previous && packet.sequence <= *previous) continue;
        previous = packet.sequence;
        // One read, one generation, one reply. The pipe and client credits
        // bound queued audio, so there is no second backlog in this process.
        auto start = Clock::now();
        stream.process(packet);
        busyMs += std::chrono::duration<double, std::milli>(Clock::now() - start).count();
        channel.send('P', &packet, sizeof(packet));
        if (++frames == 25) {
            channel.event({{"type", "metrics"}, {"frame_ms", busyMs / frames}});
            busyMs = 0;
            frames = 0;
        }
    }
}
} // namespace

int main(int argc, char** argv) {
    if (argc != 5 || std::string(argv[2]) != "base") return 2;
    auto parent = getppid();
    if (parent == 1) return 0;
    std::thread([parent] {
        while (getppid() == parent) std::this_thread::sleep_for(std::chrono::milliseconds(500));
        std::_Exit(0);
    }).detach();
    Channel channel(std::stoul(argv[3]), std::stoul(argv[4]));
    try {
        run(channel, argv[1]);
    } catch (const std::exception& e) {
        channel.event({{"type", "error"}, {"message", e.what()}});
        std::_Exit(1);
    }
}
