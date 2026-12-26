// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#pragma once

#include "driver/i2c_master.h"
#include "esp_err.h"
#include "sdkconfig.h"

#define BOARD_PIN_I2C_SDA   CONFIG_RIWA_PIN_I2C_SDA
#define BOARD_PIN_I2C_SCL   CONFIG_RIWA_PIN_I2C_SCL
#define BOARD_PIN_RTC_INT   CONFIG_RIWA_PIN_RTC_INT
#define BOARD_PIN_BUTTON    CONFIG_RIWA_PIN_BUTTON
#define BOARD_PIN_LED_RED   CONFIG_RIWA_PIN_LED_RED
#define BOARD_PIN_LED_GREEN CONFIG_RIWA_PIN_LED_GREEN
#define BOARD_PIN_LED_BLUE  CONFIG_RIWA_PIN_LED_BLUE

#define BOARD_I2C_ADDR_DPS368 0x76
#define BOARD_I2C_ADDR_RV3028 0x52
#define BOARD_I2C_HZ          100000

/** Create the I2C bus. The board has external 10k pull-ups on SDA and SCL. */
esp_err_t board_i2c_init(i2c_master_bus_handle_t *bus);
