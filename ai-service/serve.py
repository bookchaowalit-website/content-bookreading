"""Start the service on IPv4 and IPv6 at once: `python serve.py` (port from PORT, 8000 by default).

`uvicorn --host ::` listens on IPv6 only, because asyncio sets IPV6_V6ONLY. On Railway the health check then never
got through, although the service was up, so no deployment ever went live.
"""

import os
import socket

import uvicorn


def listen(port: int) -> socket.socket:
    if socket.has_dualstack_ipv6():
        return socket.create_server(("::", port), family=socket.AF_INET6, dualstack_ipv6=True, backlog=2048)
    return socket.create_server(("0.0.0.0", port), backlog=2048)


if __name__ == "__main__":
    port = int(os.getenv("PORT") or 8000)
    uvicorn.Server(uvicorn.Config("main:app", port=port)).run(sockets=[listen(port)])
