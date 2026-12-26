// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#include "ui.h"

#include "board.h"
#include "driver/gpio.h"
#include "esp_check.h"

static const char *TAG = "ui";

void ui_led_set(unsigned colours)
{
    // Common anode: a low level switches the colour on.
    gpio_set_level(BOARD_PIN_LED_RED, !(colours & UI_LED_RED));
    gpio_set_level(BOARD_PIN_LED_GREEN, !(colours & UI_LED_GREEN));
    gpio_set_level(BOARD_PIN_LED_BLUE, !(colours & UI_LED_BLUE));
}

bool ui_button_pressed(void)
{
    return gpio_get_level(BOARD_PIN_BUTTON) == 0;
}

esp_err_t ui_init(void)
{
    ui_led_set(UI_LED_OFF); // set the level first, so the LED does not flash
    const gpio_config_t leds = {
        .pin_bit_mask = BIT64(BOARD_PIN_LED_RED) | BIT64(BOARD_PIN_LED_GREEN) |
                        BIT64(BOARD_PIN_LED_BLUE),
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&leds), TAG, "LED pins");

    const gpio_config_t button = {
        .pin_bit_mask = BIT64(BOARD_PIN_BUTTON), // external pull-up R8
        .mode = GPIO_MODE_INPUT,
    };
    return gpio_config(&button);
}
