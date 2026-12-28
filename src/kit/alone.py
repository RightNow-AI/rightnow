"""Starts a server in a network of its own that holds nothing but 127.0.0.1, and passes one port of this machine's own
127.0.0.1 through to it. Whatever else the server listens on, no other machine and no other program can reach it.

    python3 -I alone.py [--tied] PORT WORD...

Linux, without administrator rights: a new user space and a new network space. Every device in that network but its own
127.0.0.1 is switched off and has no address: that is looked at before the server starts and once more when it listens,
and only then the port is opened here. The server has no right in that network and can get none, so it stays as it was
made. Exit 77: this machine does not give all that, and no server runs. When the server ends, or this program is killed
in any way, every program that is in that network is ended too. --tied: a closed standard input stops the server as a
SIGTERM does. The words are run as they are, without a shell. Standard library only.
"""
import asyncio, ctypes, errno, fcntl, os, signal, socket, struct, subprocess, sys, time

NOT_HERE, GENTLE_S = 77, 5
ON, OWN = 0x1, 0x8                                                    # what a device says: it is on, it leads to itself
LIBC = ctypes.CDLL(None, use_errno=True)


def refuse(why):
    print("alone: this machine gives no network of its own: %s" % why, file=sys.stderr, flush=True)
    sys.exit(NOT_HERE)


def devices():
    """[(name, what it says of itself, how many addresses it has)] of every device in this network."""
    try:
        with open("/proc/self/net/if_inet6") as f: six = [line.split()[-1] for line in f]
    except FileNotFoundError:                                         # this kernel has no addresses of that kind
        six = []
    out = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        for _, name in socket.if_nameindex():
            ask, four = struct.pack("16sh22x", name.encode(), 0), 1
            try: fcntl.ioctl(s, 0x8915, ask)                          # SIOCGIFADDR
            except OSError as e:
                if e.errno != errno.EADDRNOTAVAIL: raise
                four = 0
            out.append((name, struct.unpack_from("h", fcntl.ioctl(s, 0x8913, ask), 16)[0], four + six.count(name)))
    return out


def in_use(found):
    """The first of these devices that is switched on or has an address, and is not the network's own. A new network has
    a loose end for each kind of tunnel that the kernel knows: those are neither."""
    return next((name for name, says, addresses in found if not says & OWN and (says & ON or addresses)), None)


def powerless():
    """In the server's process, right before it becomes the server: no right in this network, and none that a program it
    starts could get."""
    LIBC.prctl(38, 1, 0, 0, 0)                                        # PR_SET_NO_NEW_PRIVS
    for one in range(64): LIBC.prctl(24, one, 0, 0, 0)                # PR_CAPBSET_DROP
    LIBC.prctl(47, 4, 0, 0, 0)                                        # PR_CAP_AMBIENT_CLEAR_ALL
    LIBC.capset(struct.pack("Ii", 0x20080522, 0), bytes(24))
    with open("/proc/self/status") as f: says = dict(line.split(":", 1) for line in f)
    left = [key for key in ("CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb") if int(says[key], 16)]
    if left or says["NoNewPrivs"].strip() != "1": raise RuntimeError("it keeps a right")


def own_network():
    uid, gid = os.getuid(), os.getgid()
    if LIBC.unshare(0x10000000 | 0x40000000) != 0:                    # CLONE_NEWUSER | CLONE_NEWNET
        refuse(os.strerror(ctypes.get_errno()))
    try:
        for name, text in (("setgroups", "deny"), ("uid_map", "%d %d 1" % (uid, uid)), ("gid_map", "%d %d 1" % (gid, gid))):
            with open("/proc/self/" + name, "w") as f:
                f.write(text)
        if LIBC.prctl(4, 0, 0, 0, 0) != 0:                            # PR_SET_DUMPABLE: nobody looks into this program
            refuse(os.strerror(ctypes.get_errno()))
        if name := in_use(devices()):
            refuse("%s is in use there" % name)
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:   # its own device, switched on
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
    port, ready = 0, False

    def connection_made(self, transport):
        super().connection_made(transport)
        if not Outer.ready: return transport.abort()                  # nobody is let in before the server listens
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


async def listens(port):
    try: _, line = await asyncio.open_connection("127.0.0.1", port)
    except OSError: return False
    own = line.get_extra_info("sockname")[1] == port                  # a knock can get this very number and reach itself
    line.close()
    return not own


def follow(server, tied, installs=False):
    """installs: the packages' installer, which gets 20 seconds to end. A kit's server ends its requests in its own time."""
    loop = asyncio.get_running_loop()
    deadline = None

    def stop(sig=signal.SIGTERM):
        nonlocal deadline
        if server.poll() is None:
            try: os.killpg(server.pid, sig)
            except OSError: pass
            # Both loops below collect the child. A second stop does not give it more time.
            if installs and sig != signal.SIGKILL and deadline is None:
                deadline = loop.call_later(20, stop, signal.SIGKILL)
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        loop.add_signal_handler(sig, stop, sig)
    if tied:
        def read():
            if not os.read(0, 4096):
                loop.remove_reader(0)
                stop()
        loop.add_reader(0, read)
    return stop


async def install(words):
    """Where a separate network was refused, still stop the offline installer when its caller goes."""
    child = subprocess.Popen(words, stdin=subprocess.DEVNULL, start_new_session=True)
    follow(child, True, True)
    while child.poll() is None:
        await asyncio.sleep(0.1)
    return child.returncode


async def main(outer, port, words, tied):
    Outer.port, loop = port, asyncio.get_running_loop()
    door = await loop.create_server(Outer, sock=outer)                # from now on no other program can take the port
    # In a group of its own, so that a signal to this program's group reaches it once, from here.
    try:
        server = subprocess.Popen(words, close_fds=True, stdin=subprocess.DEVNULL, start_new_session=True,
                                  preexec_fn=powerless)
    except subprocess.SubprocessError:
        refuse("a program there keeps a right")
    stop = follow(server, tied, tied and words[1:5] == ["-I", "-m", "pip", "install"])
    while server.poll() is None and not await listens(port):
        await asyncio.sleep(0.05)
    if name := in_use(devices()):
        stop(signal.SIGKILL)
        server.wait()
        refuse("%s is in use there" % name)
    Outer.ready = True
    while server.poll() is None:
        await asyncio.sleep(0.1)
    door.close()
    return server.returncode


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:8] == ["--tied", "--pip", sys.executable, "-I", "-m", "pip", "install", "--no-index"]:
        code = asyncio.run(install(args[2:]))
        os._exit(code if code >= 0 else 128 - code)
    tied = args[0] == "--tied"
    port, words = int(args[tied]), args[tied + 1:]
    outer = socket.socket()                                           # made here, so it stays in this machine's network
    outer.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    outer.bind(("127.0.0.1", port))
    own_network()
    pid, held = guard()
    code = asyncio.run(main(outer, port, words, tied))
    os.close(held)
    os.waitpid(pid, 0)
    os._exit(code if code >= 0 else 128 - code)
