# SPDX-FileCopyrightText: 2026 Mirko Häberlin
# SPDX-License-Identifier: GPL-3.0-or-later

idf_component_register(SRCS "main.c" "board_test.c"
                       REQUIRES board ui rv3028 console esp_driver_gpio esp_driver_usb_serial_jtag
                                esp_hw_support spi_flash esp_app_format)
