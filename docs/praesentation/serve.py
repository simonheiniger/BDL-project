#!/usr/bin/env python3
"""Startet die Präsentation auf http://localhost:8000 und scrcpy per Button.
Aufruf: python3 serve.py   (im Ordner docs/praesentation, Handy per USB, USB-Debugging an)"""
import http.server, subprocess, shutil

proc = None

class H(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        global proc
        if self.path != '/scrcpy':
            return self.send_error(404)
        if not shutil.which('scrcpy'):
            return self.reply(500, 'scrcpy fehlt')
        if proc and proc.poll() is None:
            return self.reply(200, 'läuft schon')
        proc = subprocess.Popen(['scrcpy', '--stay-awake'])
        self.reply(200, 'gestartet')

    def reply(self, code, text):
        self.send_response(code)
        self.send_header('Content-Type', 'text/plain; charset=utf-8')
        self.end_headers()
        self.wfile.write(text.encode())

if __name__ == '__main__':
    print('Präsentation: http://localhost:8000')
    http.server.ThreadingHTTPServer(('127.0.0.1', 8000), H).serve_forever()
