# Dustdeck privacy policy

Last updated: December 31, 2026

Dustdeck is a program for Windows that shows buttons on a tablet's web browser over your home
network. This policy covers the program from the Microsoft Store and from GitHub.

## What Dustdeck collects

Nothing. Dustdeck has no account, no analytics, no ads and no crash reporting. We, the makers of
Dustdeck, receive no information about you or how you use it.

## What stays on your PC

To do its job, Dustdeck reads and keeps some things on your own PC only:

- Your buttons and settings, in `Documents\Dustdeck` (Store version) or `%APPDATA%\Dustdeck`.
- A pairing key for each tablet you connect, so it can reconnect without the number.
- While a tablet is connected: what is playing, your Windows notifications (only if you allow it
  in Windows), browser bookmarks, open windows and PC status. These are sent only to your paired
  tablet, over your home network, and are not stored beyond what the screen shows.

## Connections Dustdeck makes

- **Your tablet**, on your home network.
- **Services you set up yourself**, only when you use them: OBS on your PC, smart lights and a Synology NAS on your
  network, Twitch and YouTube to read the live chat of a channel you name, and websites a button of
  yours opens.
- **Weather**, only if you enter a city: the city's name goes to Open-Meteo (and to OpenStreetMap when
  Open-Meteo does not know it), and its coordinates to Open-Meteo to read the forecast.
- **Cloudflare**, while a network reading is on the tablet's screen (as on the PC status page): a connection
  to 1.1.1.1 is opened every few seconds to measure the ping, and a test file is downloaded when you press the speed test. No information
  about you is sent beyond the internet address any connection shows.
- **GitHub**, once a day, to check for a new version. The Microsoft Store version does not do this;
  the Store updates it.

## Removing your data

Uninstall Dustdeck and delete the `Dustdeck` folder named above.

## Contact

Questions: https://github.com/404architect/dustdeck/discussions
