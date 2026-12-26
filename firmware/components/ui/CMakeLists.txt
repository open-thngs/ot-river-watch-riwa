# SPDX-FileCopyrightText: 2026 Mirko Häberlin
# SPDX-License-Identifier: GPL-3.0-or-later

idf_component_register(SRCS "ui.c"
                       INCLUDE_DIRS "include"
                       REQUIRES esp_driver_gpio
                       PRIV_REQUIRES board)
