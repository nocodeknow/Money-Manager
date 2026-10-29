#!/usr/bin/python3
"""Small launcher dialogs with Money Manager's desktop identity on Wayland/X11.

Requires the distribution's Python GObject bindings and GTK 4.
Exit codes match the launcher's former Zenity calls: OK 0, Close/extra 1.
"""
import argparse
import sys

import gi

gi.require_version('Gtk', '4.0')
from gi.repository import Gio, GLib, Gtk  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--question', action='store_true')
    mode.add_argument('--progress', action='store_true')
    mode.add_argument('--error', action='store_true')
    parser.add_argument('--title', default='Money Manager')
    parser.add_argument('--text', default='')
    parser.add_argument('--width', type=int, default=420)
    parser.add_argument('--icon', default='money-manager-local')
    parser.add_argument('--ok-label', default='OK')
    parser.add_argument('--cancel-label', default='Close')
    parser.add_argument('--extra-button')
    parser.add_argument('--pulsate', action='store_true')
    parser.add_argument('--no-cancel', action='store_true')
    parser.add_argument('--timeout', type=float, help='Close after this many seconds')
    args = parser.parse_args()

    # A non-unique application without a D-Bus ID uses prgname as its Wayland
    # app_id. It must match money-manager.desktop, not org.gnome.Zenity.
    GLib.set_prgname('money-manager')
    GLib.set_application_name('Money Manager')
    app = Gtk.Application(flags=Gio.ApplicationFlags.NON_UNIQUE)
    result = 1

    def finish(code, output=None):
        nonlocal result
        result = code
        if output:
            print(output, flush=True)
        app.quit()
        return GLib.SOURCE_REMOVE

    def activate(application):
        window = Gtk.ApplicationWindow(application=application, title=args.title)
        window.set_icon_name('money-manager-local')
        window.set_default_size(args.width, -1)
        window.set_resizable(False)
        window.connect('close-request', lambda _window: finish(1))
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=20)
        for edge in ('top', 'bottom', 'start', 'end'):
            getattr(box, 'set_margin_' + edge)(24)
        image = Gtk.Image.new_from_icon_name(args.icon)
        image.set_pixel_size(64)
        box.append(image)
        label = Gtk.Label(label=args.text, wrap=True, justify=Gtk.Justification.CENTER)
        box.append(label)
        if args.progress:
            spinner = Gtk.Spinner(spinning=True)
            box.append(spinner)
        else:
            buttons = Gtk.Box(spacing=10, homogeneous=True)
            if args.extra_button:
                button = Gtk.Button(label=args.extra_button)
                button.connect('clicked', lambda _button: finish(1, args.extra_button))
                buttons.append(button)
            if args.question:
                button = Gtk.Button(label=args.cancel_label)
                button.connect('clicked', lambda _button: finish(1))
                buttons.append(button)
            button = Gtk.Button(label=args.ok_label)
            button.add_css_class('suggested-action')
            button.connect('clicked', lambda _button: finish(0))
            buttons.append(button)
            box.append(buttons)
        window.set_child(box)
        window.present()
        if args.timeout is not None:
            GLib.timeout_add(max(1, int(args.timeout * 1000)), lambda: finish(5))

    app.connect('activate', activate)
    app.run([])
    return result


if __name__ == '__main__':
    sys.exit(main())
