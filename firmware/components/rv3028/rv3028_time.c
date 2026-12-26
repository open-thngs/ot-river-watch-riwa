// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

// Pure conversions without hardware access, tested in test_host/.
#include "rv3028_time.h"

#define SECONDS_PER_DAY 86400u

static uint8_t to_bcd(unsigned value)
{
    return (uint8_t)((value / 10) << 4 | value % 10);
}

static bool from_bcd(uint8_t reg, unsigned min, unsigned max, unsigned *value)
{
    if ((reg & 0x0F) > 9 || (reg >> 4) > 9) {
        return false;
    }
    *value = (reg >> 4) * 10u + (reg & 0x0F);
    return *value >= min && *value <= max;
}

// Valid for 2000-2099, where every fourth year is a leap year.
static unsigned days_in_month(unsigned year, unsigned month)
{
    static const uint8_t days[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    return days[month - 1] + (month == 2 && year % 4 == 0);
}

bool rv3028_calendar_from_epoch(uint32_t epoch, uint8_t regs[RV3028_CALENDAR_LEN])
{
    if (epoch < RV3028_EPOCH_MIN || epoch > RV3028_EPOCH_MAX) {
        return false;
    }
    const uint32_t seconds = (epoch - RV3028_EPOCH_MIN) % SECONDS_PER_DAY;
    uint32_t days = (epoch - RV3028_EPOCH_MIN) / SECONDS_PER_DAY;
    const unsigned weekday = (days + 6) % 7; // 2000-01-01 was a Saturday, 0 = Sunday

    unsigned year = 0;
    while (days >= 365u + (year % 4 == 0)) {
        days -= 365u + (year % 4 == 0);
        year++;
    }
    unsigned month = 1;
    while (days >= days_in_month(year, month)) {
        days -= days_in_month(year, month);
        month++;
    }

    regs[0] = to_bcd(seconds % 60);
    regs[1] = to_bcd(seconds / 60 % 60);
    regs[2] = to_bcd(seconds / 3600); // 24 h mode
    regs[3] = (uint8_t)weekday;
    regs[4] = to_bcd(days + 1);
    regs[5] = to_bcd(month);
    regs[6] = to_bcd(year);
    return true;
}

bool rv3028_calendar_to_epoch(const uint8_t regs[RV3028_CALENDAR_LEN], uint32_t *epoch)
{
    unsigned second, minute, hour, day, month, year;
    if (!from_bcd(regs[0], 0, 59, &second) || !from_bcd(regs[1], 0, 59, &minute) ||
        !from_bcd(regs[2], 0, 23, &hour) || !from_bcd(regs[4], 1, 31, &day) ||
        !from_bcd(regs[5], 1, 12, &month) || !from_bcd(regs[6], 0, 99, &year) ||
        day > days_in_month(year, month)) {
        return false;
    }
    uint32_t days = year * 365u + (year + 3) / 4 + day - 1;
    for (unsigned m = 1; m < month; m++) {
        days += days_in_month(year, m);
    }
    *epoch = RV3028_EPOCH_MIN + days * SECONDS_PER_DAY + hour * 3600u + minute * 60u + second;
    return true;
}
