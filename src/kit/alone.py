"""Starts a server in a network of its own that holds nothing but 127.0.0.1, and passes one port of this machine's own
127.0.0.1 through to it. Whatever else the server listens on, no other machine and no other program can reach it.

    python3 -I alone.py [--tied] PORT WORD...

Linux, without administrator rights: a new user space and a new network space. Exit 77: this machine does not give them,
and nothing was started. When the server ends, or this program is killed in any way, every program that is in that network
is ended too. --tied: a closed standard input stops the server as a SIGTERM does. The words are run as they are, without a
shell. Standard library only.
"""
import asyncio, ctypes, fcntl, os, signal, socket, struct, subprocess, sys, time

NOT_HERE, GENTLE_S = 77, 5


def refuse(why):
    print("alone: this machine gives no network of its own: %s" % why, file=sys.stderr, flush=True)
    sys.exit(NOT_HERE)


def own_network():
    uid, gid = os.getuid(), os.getgid()
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.unshare(0x10000000 | 0x40000000) != 0:                    # CLONE_NEWUSER | CLONE_NEWNET
        refuse(os.strerror(ctypes.get_errno()))
    try:
        for name, text in (("setgroups", "deny"), ("uid_map", "%d %d 1" % (uid, uid)), ("gid_map", "%d %d 1" % (gid, gid))):
            with open("/proc/self/" + name, "w") as f:
                f.write(text)
        devices = [name for _, name in socket.if_nameindex()]
        if devices != ["lo"]:
            refuse("it holds " + ", ".join(devices))
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:   # its only device, switched on
            fcntl.ioctl(s, 0x8914, struct.pack("16sh22x", b"lo", 0x1 | 0x40))
    except OSError as e:
        refuse(e.strerror)


def inside(but):
    """Every program in this network but these."""
    here, out = os.readlink("/proc/self/ns/net"), []
    for name in os.listdir("/proc"):
        if name.isdigit() and int(name) not in but:
            try:
                if os.readlink("/proc/%s/ns/net" % name) == here: out.append(int(name))
            except OSError:
                pass                                                  # gone, or not one of ours
    return out


def guard():
    """A second program that waits for this one's end, however it comes, and then ends what is left in the network."""
    ends, held = os.pipe()
    pid = os.fork()
    if pid:
        os.close(ends)
        return pid, held
    try:
        os.setsid()                                                   # a kill of the whole group leaves it
        for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP): signal.signal(sig, signal.SIG_IGN)
        os.close(held)
        null = os.open(os.devnull, os.O_RDWR)
        for fd in (0, 1, 2): os.dup2(null, fd)
        for fd in range(3, 256):
            if fd != ends:
                try: os.close(fd)
                except OSError: pass
        while os.read(ends, 1): pass
        me, since = {os.getpid(), os.getppid()} if os.getppid() != 1 else {os.getpid()}, time.monotonic()
        while True:
            left = inside(me)
            if not left: break
            hard = time.monotonic() - since > GENTLE_S
            for p in left:
                try: os.kill(p, signal.SIGKILL if hard else signal.SIGTERM)
                except OSError: pass
            time.sleep(0.05 if hard else 0.5)
    finally:
        os._exit(0)


class Side(asyncio.Protocol):
    """One end of a passed connection. What it gets goes to the other end, no faster than that one takes it."""
    def __init__(self):
        self.other, self.transport, self.early = None, None, []

    def connection_made(self, transport):
        self.transport = transport
        transport.get_extra_info("socket").setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)

    def data_received(self, data):
        if self.other: self.other.transport.write(data)
        else: self.early.append(data)

    def eof_received(self):
        if self.other and self.other.transport.can_write_eof(): self.other.transport.write_eof()
        return True

    def connection_lost(self, _):
        if self.other and self.other.transport: self.other.transport.close()

    def pause_writing(self):
        if self.other: self.other.transport.pause_reading()

    def resume_writing(self):
        if self.other: self.other.transport.resume_reading()


class Outer(Side):
    port = 0

    def connection_made(self, transport):
        super().connection_made(transport)
        transport.pause_reading()
        self.task = asyncio.get_running_loop().create_task(self.join())

    async def join(self):
        try:
            _, inner = await asyncio.get_running_loop().create_connection(Side, "127.0.0.1", self.port)
        except OSError:                                               # the server does not listen yet, or no more
            return self.transport.abort()
        self.other, inner.other = inner, self
        for data in inner.early: self.transport.write(data)
        if self.transport.is_closing(): inner.transport.close()
        else: self.transport.resume_reading()


async def main(outer, port, words, tied):
    Outer.port = port
    # In a group of its own, so that a signal to this program's group reaches it once, from here.
    server = subprocess.Popen(words, close_fds=True, stdin=subprocess.DEVNULL, start_new_session=True)
    loop = asyncio.get_running_loop()

    def stop(sig=signal.SIGTERM):
        if server.poll() is None:
            try: os.killpg(server.pid, sig)
            except OSError: pass
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        loop.add_signal_handler(sig, stop, sig)
    if tied:
        def read():
            if not os.read(0, 4096):
                loop.remove_reader(0)
                stop()
        loop.add_reader(0, read)
    door = await loop.create_server(Outer, sock=outer)
    while server.poll() is None:
        await asyncio.sleep(0.1)
    door.close()
    return server.returncode


if __name__ == "__main__":
    args = sys.argv[1:]
    tied = args[0] == "--tied"
    port, words = int(args[tied]), args[tied + 1:]
    outer = socket.create_server(("127.0.0.1", port), backlog=1024)   # made here, so it stays in this machine's network
    own_network()
    pid, held = guard()
    code = asyncio.run(main(outer, port, words, tied))
    os.close(held)
    os.waitpid(pid, 0)
    os._exit(code if code >= 0 else 128 - code)
