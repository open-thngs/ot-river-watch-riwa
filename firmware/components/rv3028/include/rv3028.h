// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#pragma once

#include <stdbool.h>
#include <stdint.h>
#include "driver/i2c_master.h"
#include "esp_err.h"
#include "rv3028_time.h"

typedef struct {
    i2c_master_dev_handle_t dev;
} rv3028_t;

/** Attach the RTC to the bus and select 24 h mode. Keeps the running time. */
esp_err_t rv3028_init(rv3028_t *rtc, i2c_master_bus_handle_t bus, uint8_t address);

/**
 * Read the time as UNIX time (UTC).
 * ESP_ERR_INVALID_STATE: the RTC lost power, its time must be set first.
 */
esp_err_t rv3028_get_time(rv3028_t *rtc, uint32_t *epoch);

/** Set calendar and UNIX counter, then mark the time as valid. */
esp_err_t rv3028_set_time(rv3028_t *rtc, uint32_t epoch);

/** Read the free-running UNIX counter, even if the time was never set. */
esp_err_t rv3028_get_counter(rv3028_t *rtc, uint32_t *counter);

/** Switch off all interrupt sources and clear their flags, so INT is released. */
esp_err_t rv3028_clear_interrupts(rv3028_t *rtc);

/** Pulse INT once per second (periodic time update interrupt). */
esp_err_t rv3028_enable_second_pulse(rv3028_t *rtc);

/**
 * Make sure the trickle charger is off: the fitted supercap is rated 2.7 V,
 * the charger would bring it to about 3.05 V.
 *
 * Changes the RAM mirror only. If the setting is stored in the RTC's EEPROM,
 * the RTC loads it again on power-up and once a day.
 */
esp_err_t rv3028_disable_trickle_charge(rv3028_t *rtc, bool *was_enabled);
