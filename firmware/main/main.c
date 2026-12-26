// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include "board.h"
#include "board_test.h"
#include "driver/gpio.h"
#include "esp_app_desc.h"
#include "esp_console.h"
#include "esp_err.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "ui.h"

static board_test_t s_test;

static int cmd_test(int argc, char **argv)
{
    board_test_run(&s_test);
    return 0;
}

static int cmd_time(int argc, char **argv)
{
    if (s_test.rtc.dev == NULL) {
        printf("RTC not available, run: test\n");
        return 1;
    }
    esp_err_t err;
    if (argc == 2) {
        char *end;
        errno = 0;
        const unsigned long long value = strtoull(argv[1], &end, 10);
        if (errno != 0 || end == argv[1] || *end != '\0' || value > UINT32_MAX) {
            printf("Usage: time [unix seconds]\n");
            return 1;
        }
        err = rv3028_set_time(&s_test.rtc, (uint32_t)value);
        if (err != ESP_OK) {
            printf("Setting the time failed: %s\n", esp_err_to_name(err));
            return 1;
        }
    }
    uint32_t epoch;
    err = rv3028_get_time(&s_test.rtc, &epoch);
    if (err != ESP_OK) {
        printf("%s\n", err == ESP_ERR_INVALID_STATE ? "Time is not set" : esp_err_to_name(err));
        return 1;
    }
    printf("%" PRIu32 "\n", epoch);
    return 0;
}

static void start_console(void)
{
    esp_console_repl_t *repl = NULL;
    esp_console_repl_config_t repl_config = ESP_CONSOLE_REPL_CONFIG_DEFAULT();
    repl_config.prompt = "riwa>";
    repl_config.task_stack_size = 6144; // the "test" command runs in this task
    const esp_console_dev_usb_serial_jtag_config_t usb_config =
        ESP_CONSOLE_DEV_USB_SERIAL_JTAG_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_console_new_repl_usb_serial_jtag(&usb_config, &repl_config, &repl));

    const esp_console_cmd_t commands[] = {
        {.command = "test", .help = "Run the board test again", .func = cmd_test},
        {.command = "time",
         .help = "Show the RTC time, or set it to UNIX seconds (UTC)",
         .hint = "[unix seconds]",
         .func = cmd_time},
    };
    for (size_t i = 0; i < sizeof(commands) / sizeof(commands[0]); i++) {
        ESP_ERROR_CHECK(esp_console_cmd_register(&commands[i]));
    }
    ESP_ERROR_CHECK(esp_console_register_help_command());
    ESP_ERROR_CHECK(esp_console_start_repl(repl));
}

void app_main(void)
{
    ESP_ERROR_CHECK(ui_init());
    ESP_ERROR_CHECK(board_i2c_init(&s_test.i2c));
    ESP_ERROR_CHECK(gpio_install_isr_service(0));

    vTaskDelay(pdMS_TO_TICKS(2000)); // let the PC reopen the USB port after a reset
    printf("RiWa firmware %s\n", esp_app_get_description()->version);
    board_test_run(&s_test);
    start_console();
}
