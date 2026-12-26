<!--
SPDX-FileCopyrightText: 2026 Mirko Häberlin
SPDX-License-Identifier: GPL-3.0-or-later
-->

# RiWa firmware (ESP-IDF)

Native firmware for the RiWa board, one image for buoy and station.
Current state: **M0**, the project skeleton with a board test. There is no
radio, sleep mode, pressure measurement or data storage yet.

## Build and flash

Needs ESP-IDF v6.1.1.

```sh
cd firmware
idf.py build
idf.py -p PORT flash monitor
```

Flashing overwrites the firmware on the board. To keep the old one:

```sh
esptool --chip esp32s3 -p PORT read-flash 0 ALL backup.bin
```

The board has no BOOT button. If it is not detected, connect GPIO0 (J3 pin 5)
to GND, press reset (SW3), remove the connection and flash again.

## Board test

The test runs after every start and prints to the USB-C port:

| Check | Expected |
|---|---|
| Flash | Size of the fitted module |
| I2C bus | DPS368 on 0x76 and RV-3028 on 0x52 |
| DPS368 | Product ID 0x10 |
| Supercap | Charger is off |
| RTC clock | Counter advances |
| RTC time | Set and valid |
| RTC INT | One pulse per second on GPIO38 |
| LED | Red, green, blue for one second each (check by eye) |
| Button | Press SW2 within 10 s |

At the end the LED is green for 2 s, or red if a check failed.

`WARN` does not mean that the board is broken:

- **RTC time not set:** normal on a new board, set it as shown below.
- **RTC INT low while idle:** the pull-up R7 goes to the supercap. If the
  supercap is empty, the signal cannot be tested.
- **Supercap charger was ON:** the charger would exceed the 2.7 V rating of the
  supercap. The test switches it off, but a setting stored in the EEPROM of the
  RTC comes back on power-up and once a day.

## Console

| Command | Effect |
|---|---|
| `test` | Run the board test again |
| `time` | Show the RTC time as UNIX seconds (UTC) |
| `time 1798276800` | Set the RTC time; `date +%s` prints the current value |
| `help` | List all commands |

## Layout

- `components/board`: pins and I2C bus. Pins can be changed under
  `idf.py menuconfig`, "RiWa board"; the defaults match `pcb/ot-riwa.kicad_pcb`.
- `components/ui`: RGB LED and button
- `components/rv3028`: real-time clock
- `main`: start-up, board test, console
- `test_host`: tests that run on the PC, `make -C test_host test`
