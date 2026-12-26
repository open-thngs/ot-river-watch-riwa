// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#pragma once

#include "driver/i2c_master.h"
#include "rv3028.h"

typedef struct {
    i2c_master_bus_handle_t i2c;
    rv3028_t rtc; // rtc.dev is NULL until the RTC has answered
} board_test_t;

/** Run all checks and print a summary. Can be repeated. */
void board_test_run(board_test_t *test);
