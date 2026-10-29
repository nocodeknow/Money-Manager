#!/usr/bin/python3
"""Exercise launcher lifecycle with fake services/browser; never touch the real app."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


class LauncherLifecycle(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        scripts = self.root / 'scripts'
        scripts.mkdir()
        shutil.copyfile(Path(__file__).with_name('local-app.sh'), scripts / 'local-app.sh')
        self.script = scripts / 'local-app.sh'
        shutil.copyfile(Path(__file__).with_name('open-app-window.sh'), scripts / 'open-app-window.sh')
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.env = dict(os.environ, PATH=str(self.bin) + ':' + os.environ['PATH'],
                        XDG_RUNTIME_DIR=str(self.root), XDG_STATE_HOME=str(self.root / 'state'), LAUNCHER_TEST_ROOT=str(self.root),
                        MONEY_MANAGER_NO_GUI='1')
        self.env.pop('MONEY_MANAGER_DEV', None)
        common = '''#!/usr/bin/python3
import os,sys
from pathlib import Path
root=Path(os.environ['LAUNCHER_TEST_ROOT'])
state=root/'active'
with (root/'calls').open('a') as log: log.write(Path(sys.argv[0]).name+' '+ ' '.join(sys.argv[1:])+'\\n')
'''
        self.command('systemctl', common + '''
if 'is-active' in sys.argv: sys.exit(0 if state.exists() else 3)
if 'start' in sys.argv: state.touch()
if 'stop' in sys.argv: state.unlink(missing_ok=True)
''')
        self.command('curl', common + '\nsys.exit(0 if state.exists() else 7)\n')
        self.command('brave-browser', common + "\n(root/'browser-ready').touch()\nsys.exit(int(os.environ.get('BROWSER_EXIT','0')))\n")
        self.command('flatpak', common + "\nif 'run' in sys.argv: (root/'browser-ready').touch()\n")
        (scripts / 'launcher-dialog.py').write_text(common + '''
if '--question' in sys.argv:
    import time
    deadline=time.monotonic()+3
    while not (root/'browser-ready').exists() and time.monotonic()<deadline: time.sleep(.01)
    if os.environ.get('DIALOG_EXTRA'): print('Stop App')
    sys.exit(1)
''')

    def command(self, name, content):
        path = self.bin / name
        path.write_text(content)
        path.chmod(0o755)

    def run_launcher(self):
        return subprocess.run(['bash', str(self.script), 'manage', '--dev'], env=self.env,
                              capture_output=True, text=True, timeout=10)

    def calls(self):
        return (self.root / 'calls').read_text()

    def test_start_then_close_stops_service(self):
        result = self.run_launcher()
        self.assertEqual(result.returncode, 0, result.stderr)
        calls = self.calls()
        self.assertIn('systemctl --user start money-manager-local.service', calls)
        self.assertIn('brave-browser --app=http://127.0.0.1:46382 --start-fullscreen', calls)
        self.assertIn('systemctl --user stop money-manager-local.service', calls)
        self.assertLess(calls.index('systemctl --user start'), calls.index('brave-browser'))
        self.assertFalse((self.root / 'active').exists())

    def test_already_running_still_stops_on_close(self):
        (self.root / 'active').touch()
        self.assertEqual(self.run_launcher().returncode, 0)
        self.assertNotIn('systemctl --user start', self.calls())
        self.assertIn('systemctl --user stop', self.calls())

    def test_stop_button_stops_once(self):
        self.env['DIALOG_EXTRA'] = '1'
        self.assertEqual(self.run_launcher().returncode, 0)
        self.assertEqual(self.calls().count('systemctl --user stop'), 1)

    def test_browser_exit_does_not_control_service_lifetime(self):
        self.env['BROWSER_EXIT'] = '1'
        self.assertEqual(self.run_launcher().returncode, 0)
        self.assertFalse((self.root / 'active').exists())

    def test_second_launcher_does_not_stop_first(self):
        import fcntl
        with (self.root / 'money-manager-local-control.lock').open('w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.assertEqual(self.run_launcher().returncode, 0)
        self.assertNotIn('systemctl --user start', self.calls())
        self.assertNotIn('systemctl --user stop', self.calls())
        self.assertNotIn('brave-browser', self.calls())

    def test_flatpak_brave_uses_app_mode(self):
        (self.bin / 'brave-browser').unlink()
        self.assertEqual(self.run_launcher().returncode, 0)
        self.assertIn('flatpak run com.brave.Browser --app=http://127.0.0.1:46382 --start-fullscreen', self.calls())

    def test_window_helper_rejects_unexpected_urls(self):
        result = subprocess.run(['bash', str(self.script.with_name('open-app-window.sh')), 'https://example.com'],
                                env=self.env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertFalse((self.root / 'browser-ready').exists())


if __name__ == '__main__':
    unittest.main()
