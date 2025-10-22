FROM mysql:8.4.6

RUN set -eux; \
    microdnf install -y tzdata; \
    microdnf clean all

RUN set -eux; \
    mkdir -p /docker-entrypoint-initdb.d; \
    printf 'USE mysql;\n' > /docker-entrypoint-initdb.d/01-timezones.sql; \
    mysql_tzinfo_to_sql /usr/share/zoneinfo >> /docker-entrypoint-initdb.d/01-timezones.sql
