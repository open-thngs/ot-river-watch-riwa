// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#include "board_test.h"

#include <inttypes.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include "board.h"
#include "driver/gpio.h"
#include "esp_chip_info.h"
#include "esp_flash.h"
#include "esp_mac.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "ui.h"

#define I2C_TIMEOUT_MS    50
#define BUTTON_TIMEOUT_MS 10000

#define DPS368_REG_PRODUCT_ID 0x0D
#define DPS368_PRODUCT_ID     0x10

typedef enum { RESULT_PASS, RESULT_WARN, RESULT_FAIL } result_t;

static const char *const RESULT_NAMES[] = {"PASS", "WARN", "FAIL"};
static unsigned s_counts[3];
static atomic_uint s_int_edges;

static void report(result_t result, const char *check, const char *detail)
{
    s_counts[result]++;
    printf("[%s] %-9s %s\n", RESULT_NAMES[result], check, detail);
}

static void test_module(void)
{
    char text[96];
    esp_chip_info_t chip;
    esp_chip_info(&chip);
    uint8_t mac[6] = {0};
    esp_efuse_mac_get_default(mac);
    printf("Chip: ESP32-S3 rev v%d.%d, MAC " MACSTR "\n", chip.revision / 100,
           chip.revision % 100, MAC2STR(mac));

    uint32_t bytes = 0;
    const esp_err_t err = esp_flash_get_physical_size(NULL, &bytes);
    if (err != ESP_OK) {
        report(RESULT_FAIL, "Flash", esp_err_to_name(err));
        return;
    }
    snprintf(text, sizeof(text), "%" PRIu32 " MB fitted", bytes / (1024 * 1024));
    report(RESULT_PASS, "Flash", text);
}

static void test_i2c_scan(board_test_t *test)
{
    char text[96];
    // Both lines are pulled up on the board. A low line would block every transfer.
    if (gpio_get_level(BOARD_PIN_I2C_SDA) == 0 || gpio_get_level(BOARD_PIN_I2C_SCL) == 0) {
        report(RESULT_FAIL, "I2C bus", "SDA or SCL is stuck low");
        return;
    }
    bool dps = false, rtc = false;
    printf("I2C scan (SDA %d, SCL %d):", BOARD_PIN_I2C_SDA, BOARD_PIN_I2C_SCL);
    for (uint8_t address = 0x08; address < 0x78; address++) {
        if (i2c_master_probe(test->i2c, address, I2C_TIMEOUT_MS) == ESP_OK) {
            printf(" 0x%02x", address);
            dps |= address == BOARD_I2C_ADDR_DPS368;
            rtc |= address == BOARD_I2C_ADDR_RV3028;
        }
    }
    printf("\n");
    if (dps && rtc) {
        report(RESULT_PASS, "I2C bus", "both devices found");
        return;
    }
    snprintf(text, sizeof(text), "missing:%s%s (check pins in menuconfig, RiWa board)",
             dps ? "" : " DPS368 0x76", rtc ? "" : " RV-3028 0x52");
    report(RESULT_FAIL, "I2C bus", text);
}

static void test_dps368(board_test_t *test)
{
    char text[96];
    const i2c_device_config_t config = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = BOARD_I2C_ADDR_DPS368,
        .scl_speed_hz = BOARD_I2C_HZ,
    };
    i2c_master_dev_handle_t dev;
    esp_err_t err = i2c_master_bus_add_device(test->i2c, &config, &dev);
    uint8_t id = 0;
    if (err == ESP_OK) {
        const uint8_t reg = DPS368_REG_PRODUCT_ID;
        err = i2c_master_transmit_receive(dev, &reg, 1, &id, 1, I2C_TIMEOUT_MS);
        i2c_master_bus_rm_device(dev);
    }
    if (err != ESP_OK) {
        report(RESULT_FAIL, "DPS368", "no answer");
        return;
    }
    snprintf(text, sizeof(text), "product ID 0x%02x, expected 0x%02x", id, DPS368_PRODUCT_ID);
    report(id == DPS368_PRODUCT_ID ? RESULT_PASS : RESULT_FAIL, "DPS368", text);
}

static void IRAM_ATTR on_rtc_int(void *arg)
{
    atomic_fetch_add(&s_int_edges, 1);
}

static void test_rtc_int(board_test_t *test)
{
    char text[96];
    // No internal pull-up: R7 connects INT to the supercap, which would be charged by it.
    const gpio_config_t config = {
        .pin_bit_mask = BIT64(BOARD_PIN_RTC_INT),
        .mode = GPIO_MODE_INPUT,
        .intr_type = GPIO_INTR_NEGEDGE,
    };
    if (gpio_config(&config) != ESP_OK || rv3028_clear_interrupts(&test->rtc) != ESP_OK) {
        report(RESULT_FAIL, "RTC INT", "setup failed");
        return;
    }
    vTaskDelay(pdMS_TO_TICKS(10));
    if (gpio_get_level(BOARD_PIN_RTC_INT) == 0) {
        report(RESULT_WARN, "RTC INT", "low while idle: supercap empty (R7 pulls up to it)");
        return;
    }

    atomic_store(&s_int_edges, 0);
    esp_err_t err = gpio_isr_handler_add(BOARD_PIN_RTC_INT, on_rtc_int, NULL);
    if (err == ESP_OK) {
        err = rv3028_enable_second_pulse(&test->rtc);
        vTaskDelay(pdMS_TO_TICKS(3200));
        gpio_isr_handler_remove(BOARD_PIN_RTC_INT);
    }
    gpio_intr_disable(BOARD_PIN_RTC_INT);
    rv3028_clear_interrupts(&test->rtc);

    const unsigned edges = atomic_load(&s_int_edges);
    snprintf(text, sizeof(text), "%u pulses in 3.2 s on GPIO%d, expected 3 or 4", edges,
             BOARD_PIN_RTC_INT);
    report(err == ESP_OK && (edges == 3 || edges == 4) ? RESULT_PASS : RESULT_WARN, "RTC INT",
           text);
}

static void test_rtc(board_test_t *test)
{
    char text[96];
    if (test->rtc.dev == NULL &&
        rv3028_init(&test->rtc, test->i2c, BOARD_I2C_ADDR_RV3028) != ESP_OK) {
        report(RESULT_FAIL, "RTC", "no answer");
        return;
    }

    bool charging = false;
    if (rv3028_disable_trickle_charge(&test->rtc, &charging) != ESP_OK) {
        report(RESULT_FAIL, "Supercap", "cannot read the charger setting");
    } else if (charging) {
        report(RESULT_WARN, "Supercap", "charger was ON, switched off until the RTC reloads it");
    } else {
        report(RESULT_PASS, "Supercap", "charger is off");
    }

    uint32_t before = 0, after = 0;
    esp_err_t err = rv3028_get_counter(&test->rtc, &before);
    vTaskDelay(pdMS_TO_TICKS(2500));
    if (err == ESP_OK) {
        err = rv3028_get_counter(&test->rtc, &after);
    }
    const uint32_t ticks = after - before;
    snprintf(text, sizeof(text), "advanced %" PRIu32 " s in 2.5 s", ticks);
    report(err == ESP_OK && (ticks == 2 || ticks == 3) ? RESULT_PASS : RESULT_FAIL, "RTC clock",
           err == ESP_OK ? text : esp_err_to_name(err));

    uint32_t epoch;
    err = rv3028_get_time(&test->rtc, &epoch);
    if (err == ESP_OK) {
        const time_t now = epoch;
        struct tm utc;
        gmtime_r(&now, &utc);
        strftime(text, sizeof(text), "%Y-%m-%d %H:%M:%S UTC", &utc);
        report(RESULT_PASS, "RTC time", text);
    } else if (err == ESP_ERR_INVALID_STATE) {
        report(RESULT_WARN, "RTC time", "not set, use: time <unix seconds>");
    } else {
        report(RESULT_FAIL, "RTC time", esp_err_to_name(err));
    }

    test_rtc_int(test);
}

static void test_led(void)
{
    static const struct {
        ui_led_t led;
        const char *name;
    } steps[] = {{UI_LED_RED, "red"}, {UI_LED_GREEN, "green"}, {UI_LED_BLUE, "blue"}};

    printf("[LOOK] LED      ");
    for (size_t i = 0; i < sizeof(steps) / sizeof(steps[0]); i++) {
        printf(" %s", steps[i].name);
        fflush(stdout);
        ui_led_set(steps[i].led);
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
    ui_led_set(UI_LED_OFF);
    printf("  <- did the colours match?\n");
}

static void test_button(void)
{
    if (ui_button_pressed()) {
        report(RESULT_FAIL, "Button", "low before the test: held down or shorted");
        return;
    }
    printf("Press button SW2 within %d s ...\n", BUTTON_TIMEOUT_MS / 1000);
    for (int waited = 0; waited < BUTTON_TIMEOUT_MS; waited += 20) {
        vTaskDelay(pdMS_TO_TICKS(20));
        if (ui_button_pressed()) {
            report(RESULT_PASS, "Button", "press detected");
            return;
        }
    }
    report(RESULT_WARN, "Button", "no press detected");
}

void board_test_run(board_test_t *test)
{
    memset(s_counts, 0, sizeof(s_counts));
    printf("\n===== RiWa board test =====\n");
    test_module();
    test_i2c_scan(test);
    test_dps368(test);
    test_rtc(test);
    test_led();
    test_button();
    printf("===== %u passed, %u warnings, %u failed =====\n\n", s_counts[RESULT_PASS],
           s_counts[RESULT_WARN], s_counts[RESULT_FAIL]);
    ui_led_set(s_counts[RESULT_FAIL] ? UI_LED_RED : UI_LED_GREEN);
    vTaskDelay(pdMS_TO_TICKS(2000));
    ui_led_set(UI_LED_OFF);
}
