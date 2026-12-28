"""The way of the agents to the internet. The program that opened the machine makes each connection, and decides which ones: here nothing is trusted to."""
import asyncio
import socket
import struct

OUTSIDE = (socket.VMADDR_CID_HOST, 1025)
IP_TRANSPARENT = 19
NAMES = "10.213.255.254"


async def ask(line):
    loop = asyncio.get_running_loop()
    there = socket.socket(socket.AF_VSOCK, socket.SOCK_STREAM)
    there.setblocking(False)
    try:
        await loop.sock_connect(there, OUTSIDE)
        reader, writer = await asyncio.open_connection(sock=there)
    except BaseException:
        there.close()
        raise
    writer.write(line.encode() + b"\n")
    return reader, writer, (await reader.readline()).decode().strip()


async def copy(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
        if writer.can_write_eof():
            writer.write_eof()
    except (OSError, RuntimeError):
        writer.close()


async def reach(reader, writer):
    host, port = writer.get_extra_info("sockname")[:2]  # where the agent wanted to go
    there = None
    try:
        from_there, there, said = await ask(f"tcp {host} {port}")
        if said == "ok":
            await asyncio.gather(copy(reader, there), copy(from_there, writer))
        else:
            writer.transport.abort()
    except OSError:
        pass
    finally:
        for one in (writer, there):
            if one:
                one.close()


async def name(query):
    """Answers a question of DNS: the addresses of IPv4 of a name, and that there is nothing of the rest."""
    head, at, labels = query[:12], 12, []
    if len(query) < 17 or query[2] & 0x80 or struct.unpack("!H", head[4:6])[0] != 1:
        return None
    while query[at]:
        size = query[at]
        labels.append(query[at + 1:at + 1 + size].decode("ascii"))
        at += size + 1
    end = at + 5
    kind, group = struct.unpack("!HH", query[at + 1:end])
    asked = ".".join(labels)
    found = []
    if (kind, group) == (1, 1) and asked and all(c.isalnum() or c in "-_." for c in asked):
        _, writer, said = await ask(f"name {asked}")
        writer.close()
        found = said.split()[:20]
    code = 3 if (kind, group) == (1, 1) and not found else 0
    answers = b"".join(b"\xc0\x0c" + struct.pack("!HHIH", 1, 1, 30, 4) + socket.inet_aton(one) for one in found)
    return head[:2] + struct.pack("!HHHHH", 0x8180 | code, 1, len(found), 0, 0) + query[12:end] + answers


class Datagrams(asyncio.DatagramProtocol):
    def __init__(self):
        self.doing = set()

    def connection_made(self, transport):
        self.transport = transport

    def datagram_received(self, data, address):
        task = asyncio.ensure_future(self.answer(data, address))
        self.doing.add(task)
        task.add_done_callback(self.doing.discard)

    async def answer(self, data, address):
        try:
            said = await name(data)
        except (OSError, IndexError, UnicodeError, struct.error):
            return
        if said:
            self.transport.sendto(said, address)


async def stream(reader, writer):
    try:
        while True:
            size = struct.unpack("!H", await reader.readexactly(2))[0]
            said = await name(await reader.readexactly(size))
            if not said:
                break
            writer.write(struct.pack("!H", len(said)) + said)
            await writer.drain()
    except (OSError, IndexError, UnicodeError, struct.error, asyncio.IncompleteReadError):
        pass
    finally:
        writer.close()


async def main():
    door = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    door.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    door.setsockopt(socket.SOL_IP, IP_TRANSPARENT, 1)
    door.bind(("127.0.0.1", 1025))
    await asyncio.get_running_loop().create_datagram_endpoint(Datagrams, local_addr=(NAMES, 53))
    servers = [await asyncio.start_server(reach, sock=door, backlog=1024), await asyncio.start_server(stream, NAMES, 53)]
    await asyncio.gather(*(one.serve_forever() for one in servers))


if __name__ == "__main__":
    asyncio.run(main())
