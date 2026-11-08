// TEST-ONLY mock of the Rust app-web HTTP/WebSocket presentation surface.
// No QUIC, Holochain, AV1 frames, admission, or real live-video streaming.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';

let state = { state: 'ready', agent: 'mock-test-agent', watch: null };
let websocketCount = 0;
let watchStarts = 0;
const sockets = new Set();
const HOST = '127.0.0.1:4480';
const ORIGIN = 'http://127.0.0.1:4480';
const respond = (res, code, body) => {
  const b = JSON.stringify(body);
  res.writeHead(code, {'Content-Type':'application/json','Content-Length':Buffer.byteLength(b),'Cache-Control':'no-store'});
  res.end(b);
};
const accepted = req => req.headers.host === HOST && (!req.headers.origin || req.headers.origin === ORIGIN);
const server = createServer((req,res) => {
  if(!accepted(req)) return respond(res,403,{error:'Host/Origin must match'});
  if(req.method === 'GET' && req.url === '/api/state') return respond(res,200,state);
  if(req.method === 'GET' && req.url === '/api/sessions') return respond(res,200,[{
    session_id:'mock-test-session',publisher:'mock-agent-123',
    title:'MOCK synthetic session (no video)',private:false,
    source:'Screen',expires_at:Date.now()+120000
  }]);
  if(req.method === 'GET' && req.url === '/mock/diagnostics')
    return respond(res,200,{websocketCount,watchStarts,state:state.state});
  if(req.method === 'POST' && req.url === '/api/watch') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      let request;
      try{request=JSON.parse(body);} catch {return respond(res,400,{error:'invalid request'});}
      if(state.state !== 'ready')return respond(res,409,{error:'already busy'});
      if(request.session_id !== 'mock-test-session') return respond(res,400,{error:'no such session'});
      watchStarts++;
      state = {state:'watching',watch:{state:'connecting',session_id:request.session_id,finished:false}};
      respond(res,200,state);
    });
    return;
  }
  if(req.method === 'POST' && req.url === '/api/watch/stop') {
    state = {state:'ready',watch:null};
    for(const socket of sockets) { socket.end(); sockets.delete(socket); }
    return respond(res,200,state);
  }
  respond(res,404,{error:'no such route'});
});
server.on('upgrade',(req,socket)=>{
  if(!accepted(req) || req.url!=='/api/watch/video' || !req.headers['sec-websocket-key']){
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return;
  }
  const accept = createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  websocketCount++;
  sockets.add(socket);
  socket.on('close',()=>sockets.delete(socket));
});
server.listen(4480,'127.0.0.1',()=>console.log('MOCK ONLY MoQ HTTP/WebSocket service on 127.0.0.1:4480'));
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{for(const s of sockets)s.destroy();server.close();});
