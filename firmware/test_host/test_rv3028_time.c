// SPDX-FileCopyrightText: 2026 Mirko Häberlin
// SPDX-License-Identifier: GPL-3.0-or-later

// Host test: compares the RTC calendar conversion with the C library.
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include "rv3028_time.h"

static unsigned bcd(int value) { return (unsigned)(value / 10 * 16 + value % 10); }

static void check(uint32_t epoch)
{
    uint8_t regs[RV3028_CALENDAR_LEN];
    uint32_t back = 0;
    assert(rv3028_calendar_from_epoch(epoch, regs));
    const time_t t = epoch;
    struct tm tm;
    gmtime_r(&t, &tm);
    const unsigned expected[] = {bcd(tm.tm_sec),  bcd(tm.tm_min),     bcd(tm.tm_hour),
                                 tm.tm_wday,      bcd(tm.tm_mday),    bcd(tm.tm_mon + 1),
                                 bcd(tm.tm_year - 100)};
    for (int i = 0; i < RV3028_CALENDAR_LEN; i++) {
        assert(regs[i] == expected[i]);
    }
    assert(rv3028_calendar_to_epoch(regs, &back) && back == epoch);
}

int main(void)
{
    unsigned long count = 0;
    for (uint64_t t = RV3028_EPOCH_MIN; t <= RV3028_EPOCH_MAX; t += 7919) { // prime step
        check((uint32_t)t);
        count++;
    }
    for (uint64_t t = RV3028_EPOCH_MIN; t <= RV3028_EPOCH_MAX; t += 86400) {
        check((uint32_t)t);         // first second of each day
        check((uint32_t)t + 86399); // last second of each day
    }

    uint8_t regs[RV3028_CALENDAR_LEN];
    uint32_t epoch;
    assert(!rv3028_calendar_from_epoch(RV3028_EPOCH_MIN - 1, regs));
    assert(!rv3028_calendar_from_epoch(RV3028_EPOCH_MAX + 1, regs));
    static const uint8_t invalid[][RV3028_CALENDAR_LEN] = {
        {0x60, 0, 0, 0, 0x01, 0x01, 0x26}, // second 60
        {0x0A, 0, 0, 0, 0x01, 0x01, 0x26}, // not BCD
        {0, 0, 0x24, 0, 0x01, 0x01, 0x26}, // hour 24
        {0, 0, 0, 0, 0x29, 0x02, 0x26},    // 29 February in a common year
        {0, 0, 0, 0, 0x00, 0x01, 0x26},    // day 0
        {0, 0, 0, 0, 0x01, 0x13, 0x26},    // month 13
    };
    for (size_t i = 0; i < sizeof(invalid) / sizeof(invalid[0]); i++) {
        assert(!rv3028_calendar_to_epoch(invalid[i], &epoch));
    }
    printf("rv3028_time: ok (%lu times)\n", count);
    return 0;
}
