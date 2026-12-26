# SPDX-FileCopyrightText: 2026 Mirko Häberlin
# SPDX-License-Identifier: GPL-3.0-or-later

CFLAGS += -std=c11 -D_DEFAULT_SOURCE -Wall -Wextra -Werror -I../components/rv3028/include

test: test_rv3028_time
	./test_rv3028_time

test_rv3028_time: test_rv3028_time.c ../components/rv3028/rv3028_time.c
	$(CC) $(CFLAGS) -o $@ $^

.PHONY: test
