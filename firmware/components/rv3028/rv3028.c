// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

#include "rv3028.h"

#include <string.h>
#include "esp_check.h"

#define REG_SECONDS  0x00
#define REG_STATUS   0x0E
#define REG_CONTROL1 0x0F
#define REG_CONTROL2 0x10
#define REG_UNIX     0x1B
#define REG_BACKUP   0x37

#define STATUS_PORF          (1 << 0)
#define STATUS_INT_FLAGS     0x1E     // EVF, AF, TF, UF
#define CONTROL1_USEL        (1 << 4) // 0: update interrupt every second
#define CONTROL2_12_24       (1 << 1)
#define CONTROL2_UIE         (1 << 5)
#define CONTROL2_INT_ENABLES 0x7C     // EIE, AIE, TIE, UIE, CLKIE
#define BACKUP_TCE           (1 << 5)

#define TIMEOUT_MS 50

static const char *TAG = "rv3028";

static esp_err_t read_regs(rv3028_t *rtc, uint8_t reg, uint8_t *data, size_t len)
{
    return i2c_master_transmit_receive(rtc->dev, &reg, 1, data, len, TIMEOUT_MS);
}

static esp_err_t write_regs(rv3028_t *rtc, uint8_t reg, const uint8_t *data, size_t len)
{
    uint8_t buffer[1 + RV3028_CALENDAR_LEN];
    if (len > sizeof(buffer) - 1) {
        return ESP_ERR_INVALID_SIZE;
    }
    buffer[0] = reg;
    memcpy(&buffer[1], data, len);
    return i2c_master_transmit(rtc->dev, buffer, 1 + len, TIMEOUT_MS);
}

static esp_err_t update_bits(rv3028_t *rtc, uint8_t reg, uint8_t mask, uint8_t value)
{
    uint8_t current;
    ESP_RETURN_ON_ERROR(read_regs(rtc, reg, &current, 1), TAG, "read 0x%02x", reg);
    const uint8_t next = (current & ~mask) | (value & mask);
    return next == current ? ESP_OK : write_regs(rtc, reg, &next, 1);
}

esp_err_t rv3028_init(rv3028_t *rtc, i2c_master_bus_handle_t bus, uint8_t address)
{
    const i2c_device_config_t config = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = address,
        .scl_speed_hz = 100000,
    };
    ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(bus, &config, &rtc->dev), TAG, "add device");
    const esp_err_t err = update_bits(rtc, REG_CONTROL2, CONTROL2_12_24, 0);
    if (err != ESP_OK) {
        i2c_master_bus_rm_device(rtc->dev);
        rtc->dev = NULL;
    }
    return err;
}

esp_err_t rv3028_get_time(rv3028_t *rtc, uint32_t *epoch)
{
    uint8_t status;
    ESP_RETURN_ON_ERROR(read_regs(rtc, REG_STATUS, &status, 1), TAG, "status");
    if (status & STATUS_PORF) {
        return ESP_ERR_INVALID_STATE;
    }
    // The RTC freezes the calendar registers during a burst read.
    uint8_t regs[RV3028_CALENDAR_LEN];
    ESP_RETURN_ON_ERROR(read_regs(rtc, REG_SECONDS, regs, sizeof(regs)), TAG, "calendar");
    return rv3028_calendar_to_epoch(regs, epoch) ? ESP_OK : ESP_ERR_INVALID_RESPONSE;
}

esp_err_t rv3028_set_time(rv3028_t *rtc, uint32_t epoch)
{
    uint8_t regs[RV3028_CALENDAR_LEN];
    if (!rv3028_calendar_from_epoch(epoch, regs)) {
        return ESP_ERR_INVALID_ARG;
    }
    const uint8_t counter[4] = {epoch, epoch >> 8, epoch >> 16, epoch >> 24};
    ESP_RETURN_ON_ERROR(write_regs(rtc, REG_UNIX, counter, sizeof(counter)), TAG, "counter");
    // Writing the seconds register restarts the running second.
    ESP_RETURN_ON_ERROR(write_regs(rtc, REG_SECONDS, regs, sizeof(regs)), TAG, "calendar");
    return update_bits(rtc, REG_STATUS, STATUS_PORF, 0);
}

esp_err_t rv3028_get_counter(rv3028_t *rtc, uint32_t *counter)
{
    // The counter is not frozen while it is read: accept two equal reads only.
    uint8_t first[4], second[4];
    for (int attempt = 0; attempt < 3; attempt++) {
        ESP_RETURN_ON_ERROR(read_regs(rtc, REG_UNIX, first, sizeof(first)), TAG, "counter");
        ESP_RETURN_ON_ERROR(read_regs(rtc, REG_UNIX, second, sizeof(second)), TAG, "counter");
        if (memcmp(first, second, sizeof(first)) == 0) {
            *counter = first[0] | (uint32_t)first[1] << 8 | (uint32_t)first[2] << 16 |
                       (uint32_t)first[3] << 24;
            return ESP_OK;
        }
    }
    return ESP_ERR_INVALID_RESPONSE;
}

esp_err_t rv3028_clear_interrupts(rv3028_t *rtc)
{
    ESP_RETURN_ON_ERROR(update_bits(rtc, REG_CONTROL2, CONTROL2_INT_ENABLES, 0), TAG, "enables");
    return update_bits(rtc, REG_STATUS, STATUS_INT_FLAGS, 0);
}

esp_err_t rv3028_enable_second_pulse(rv3028_t *rtc)
{
    ESP_RETURN_ON_ERROR(update_bits(rtc, REG_CONTROL1, CONTROL1_USEL, 0), TAG, "USEL");
    return update_bits(rtc, REG_CONTROL2, CONTROL2_UIE, CONTROL2_UIE);
}

esp_err_t rv3028_disable_trickle_charge(rv3028_t *rtc, bool *was_enabled)
{
    uint8_t backup;
    ESP_RETURN_ON_ERROR(read_regs(rtc, REG_BACKUP, &backup, 1), TAG, "backup");
    *was_enabled = backup & BACKUP_TCE;
    return update_bits(rtc, REG_BACKUP, BACKUP_TCE, 0);
}
