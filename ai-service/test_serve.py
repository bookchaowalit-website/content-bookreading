import socket

import pytest

import serve


@pytest.mark.skipif(not socket.has_dualstack_ipv6(), reason="no IPv6 here")
@pytest.mark.parametrize("address", ["127.0.0.1", "::1"])
def test_listens_on_ipv4_and_ipv6(address):
    with serve.listen(0) as server:
        socket.create_connection((address, server.getsockname()[1]), timeout=5).close()
