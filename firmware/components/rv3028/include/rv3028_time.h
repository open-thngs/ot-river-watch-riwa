// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#pragma once

#include <stdbool.h>
#include <stdint.h>

/** Range of the RV-3028 calendar: 2000-01-01 to 2099-12-31, UTC. */
#define RV3028_EPOCH_MIN 946684800u
#define RV3028_EPOCH_MAX 4102444799u

/** Number of calendar registers (seconds to year, 0x00-0x06). */
#define RV3028_CALENDAR_LEN 7

/** Convert UNIX time (UTC) to calendar registers. False if out of range. */
bool rv3028_calendar_from_epoch(uint32_t epoch, uint8_t regs[RV3028_CALENDAR_LEN]);

/** Convert calendar registers to UNIX time (UTC). False if they are invalid. */
bool rv3028_calendar_to_epoch(const uint8_t regs[RV3028_CALENDAR_LEN], uint32_t *epoch);
