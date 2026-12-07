# Host Hardening & Firewall Checklist

## 1. Firewall (`ufw`) & Docker Bypass Prevention
Docker modifies `iptables` directly (`DOCKER-USER` / `DOCKER` chains), which **bypasses `ufw`** for any port published with `-p 8000:8000` (without `127.0.0.1:`).
- **Rule in this repo:** `postgres` (`127.0.0.1:5432`), `redis` (`127.0.0.1:6379`), `searxng` (`127.0.0.1:18080`), and `minio` console (`127.0.0.1:9001`) are bound strictly to `127.0.0.1`. Only `80` and `443` (Caddy / nginx) are published on `0.0.0.0`.
- **Host UFW setup:**
  ```bash
  sudo ufw default deny incoming
  sudo ufw default allow outgoing
  sudo ufw allow 22/tcp
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  sudo ufw allow 443/udp   # HTTP/3 QUIC for Caddy
  sudo ufw enable
  sudo ufw status verbose
  ```

## 2. SSH Hardening (`/etc/ssh/sshd_config`)
- `PermitRootLogin no`
- `PasswordAuthentication no` (SSH keys only)
- `MaxAuthTries 3`
- Verify: `sudo sshd -T | grep -E 'permitrootlogin|passwordauthentication'`

## 3. Unattended Security Upgrades & `fail2ban`
```bash
sudo apt-get update && sudo apt-get install -y unattended-upgrades fail2ban
sudo dpkg-reconfigure -plow unattended-upgrades
sudo systemctl enable --now fail2ban
sudo fail2ban-client status sshd
```

## 4. Swap & Memory (`2 vCPU, 6.6 GB RAM, 2 GB swap`)
- Verify swap & swappiness (`10` recommended):
  ```bash
  free -h
  cat /proc/sys/vm/swappiness
  # If > 10:
  echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf
  sudo sysctl -p /etc/sysctl.d/99-swappiness.conf
  ```

## 5. Disk Usage Alerts
Add a daily cron check to alert if `/` exceeds `80%`:
```bash
df -h / | awk 'NR==2 {gsub("%","",$5); if ($5 > 80) print "ALERT: disk at "$5"%"}'
```

## 6. External Scan Check (What an Outsider Should See)
From a separate machine (not the server):
```bash
nmap -Pn -p 22,80,443,5432,6379,8000,9000,9001,18080 <SERVER_IP>
```
- **Expected open:** `22`, `80`, `443` only.
- **Expected filtered/closed:** `5432` (Postgres), `6379` (Redis), `8000` (Backend), `9000`/`9001` (MinIO), `18080` (SearXNG).
- **Expected HTTP check:** `curl -I https://<DOMAIN>/health/deep` → `403`.
