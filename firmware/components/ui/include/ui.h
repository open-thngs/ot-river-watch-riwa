// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#pragma once

#include <stdbool.h>
#include "esp_err.h"

typedef enum {
    UI_LED_OFF   = 0,
    UI_LED_RED   = 1 << 0,
    UI_LED_GREEN = 1 << 1,
    UI_LED_BLUE  = 1 << 2,
} ui_led_t;

/** Configure LED and button pins. The LED starts switched off. */
esp_err_t ui_init(void);

/** Switch on exactly the given colours (bitwise OR of ui_led_t). */
void ui_led_set(unsigned colours);

/** True while the button is held down (not debounced). */
bool ui_button_pressed(void);
