# tiny_http 0.12.0, changed for Dustdeck

The original is https://github.com/tiny-http/tiny-http (MIT or Apache-2.0, see the LICENSE files). Its tests,
examples and benches are left out. Every change is marked "Dustdeck:" in the code. They keep one device on the
network from stopping the server:

- the announced length of a body is never allocated, and a body over a limit ends the connection
- a body is read on the connection's own thread, before the request is handed over
- connections that stall, in either direction, time out; there is a limit to connections, line length and headers
- one request at a time per connection
- no chunked bodies and no `Connection: upgrade` stream; a request that trickles in has a deadline
- a connection is closed when an answer could not be written whole, or the HTTP version is unknown
- an error while accepting a connection does not end the server
