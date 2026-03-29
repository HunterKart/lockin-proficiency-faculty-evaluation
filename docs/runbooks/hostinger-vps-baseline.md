# Hostinger VPS Baseline

This runbook captures the server-level setup that used to live in `infra/README.md`.
It is operational reference material, not part of the active compose configuration.

## SSH Hardening

Recommended baseline:

- Create a non-root sudo user such as `proficiency-deploy`
- Move SSH to a non-default port such as `22222`
- Require public-key authentication
- Disable root SSH
- Keep the Hostinger web console open until the new login path is verified

Suggested flow:

1. Create the deploy user and add it to `sudo`
2. Install the deploy user SSH key with strict permissions
3. Add an SSH config drop-in under `/etc/ssh/sshd_config.d/`
4. If socket activation is enabled, update `ssh.socket` listeners as well
5. Verify login on the new port before disabling password auth
6. After verification, disable password and keyboard-interactive auth

Useful checks:

- `sshd -t`
- `systemctl restart ssh.socket && systemctl restart ssh`
- `sshd -T | egrep '^(port|permitrootlogin|passwordauthentication|pubkeyauthentication|allowusers) '`
- `ss -ltnp | egrep '(:22|:22222)'`

## Firewall And Fail2Ban

Recommended inbound ports only:

- `22222/tcp` for SSH
- `80/tcp` for HTTP
- `443/tcp` for HTTPS

Suggested flow:

1. Restrict the Hostinger firewall to those ports
2. Apply the same rule set with UFW
3. Configure Fail2Ban for SSH on the chosen port
4. Validate externally with a port scan

Useful checks:

- `sudo ufw status verbose`
- `sudo fail2ban-client -t`
- `sudo fail2ban-client status sshd`
- `nmap -Pn -p- <VPS-IP> --reason`

## Server Maintenance

Recommended baseline:

- Enable unattended security upgrades
- Verify log rotation is active
- Keep persistent journald logs if you need longer local history
- Use a lightweight scheduled malware scan only if it fits the server budget

Useful checks:

- `systemctl list-timers '*apt*'`
- `sudo logrotate -d /etc/logrotate.conf`
- `sudo journalctl -u fail2ban -n 100 --no-pager`

## Deployment Notes

- Dokploy-specific compose and env handling live under `infra/`
- App-level deployment validation should use `make infra-check`
- Database migrations on the VPS still run inside the backend container:

```bash
sudo docker exec -it <backend-container-name> /opt/venv/bin/alembic -c /app/alembic.ini upgrade head
```
