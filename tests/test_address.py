"""从 localhost 打开要转到 127.0.0.1，出处链接才认得出是本站的。不调用模型。"""
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from starlette.testclient import TestClient
from backend.webapp import application


class Address(unittest.TestCase):
    def test_localhost_goes_to_loopback(self):
        ai = SimpleNamespace(base_url='https://example.com')
        with tempfile.TemporaryDirectory() as folder:
            app = application(1,data=Path(folder),ai=ai,web_port=5198)
            client = TestClient(app,base_url='http://localhost:5198')
            reply = client.get('/?a=1',follow_redirects=False)
            self.assertEqual(reply.status_code,307)
            self.assertEqual(reply.headers['location'],'http://127.0.0.1:5198/?a=1')
            # 接口不转：cookie 没有时照常拒绝
            self.assertEqual(client.post('/api/sessions',json={}).status_code,403)


if __name__=='__main__':
    unittest.main()
