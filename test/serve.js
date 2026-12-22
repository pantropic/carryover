const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

http
  .createServer((req, res) => {
    const file = path.join(root, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
    fs.readFile(file, (err, data) => {
      if (err) return res.writeHead(404).end('not found');
      res.writeHead(200, { 'content-type': `${types[path.extname(file)] || 'text/plain'}; charset=utf-8`, 'cache-control': 'no-store' }).end(data);
    });
  })
  .listen(8765, '127.0.0.1', () => console.log('http://127.0.0.1:8765/test/mock.html'));
