FROM mysql:8.4.6

RUN set -eux; \
    microdnf install -y tzdata; \
    microdnf clean all

ENV TZ=Asia/Manila

RUN ln -snf "/usr/share/zoneinfo/${TZ}" /etc/localtime && echo "${TZ}" > /etc/timezone

COPY conf.d/*.cnf /etc/my.cnf.d/

RUN set -eux; \
    mkdir -p /docker-entrypoint-initdb.d; \
    printf 'USE mysql;\n' > /docker-entrypoint-initdb.d/01-timezones.sql; \
    mysql_tzinfo_to_sql /usr/share/zoneinfo >> /docker-entrypoint-initdb.d/01-timezones.sql
