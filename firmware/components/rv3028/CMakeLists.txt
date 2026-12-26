# SPDX-FileCopyrightText: 2026 Mirko Häberlin
# SPDX-License-Identifier: GPL-3.0-or-later

idf_component_register(SRCS "rv3028.c" "rv3028_time.c"
                       INCLUDE_DIRS "include"
                       REQUIRES esp_driver_i2c)
