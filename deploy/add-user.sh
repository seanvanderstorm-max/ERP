#!/usr/bin/env bash
# Adds one more RoofUs sign-in (run by "Add RoofUs User.cmd" over ssh -t, as root on the server).
# Prompts for email, display name and password; the password is bcrypt-hashed and never stored.
# Writes DEX_USER<n>_* into /opt/roofus/.env (slots 2-5) and /opt/roofus/state/member-<n>.json,
# which the deploy then turns into a full-access membership (same grants as the owner).
set -euo pipefail
ROOT=/opt/roofus; ENV=$ROOT/.env; COMPANY=$ROOT/state/company.json
[[ -f $ENV && -f $COMPANY ]] || { echo "server not bootstrapped yet"; exit 1; }
command -v htpasswd >/dev/null || { apt-get update -qq && apt-get install -y -qq apache2-utils >/dev/null; }
SLOT=""; for n in 2 3 4 5; do grep -q "^DEX_USER${n}_EMAIL=" "$ENV" || { SLOT=$n; break; }; done
[[ -n $SLOT ]] || { echo "all 4 extra user slots are used"; exit 1; }
echo "== Adding RoofUs user (slot $SLOT)"
read -r -p "New user's login email: " EMAIL
[[ $EMAIL =~ ^[^@[:space:]\'\"]+@[^@[:space:]\'\"]+\.[^@[:space:]\'\"]+$ ]] || { echo "that does not look like an email"; exit 1; }
if grep -qi "^DEX_\(OWNER\|USER[0-9]\)_EMAIL=$EMAIL$" "$ENV"; then echo "$EMAIL already has a login"; exit 1; fi
read -r -p "New user's display name: " NAME
NAME=${NAME//[\'\"\$\`\\]/}; [[ -n $NAME ]] || NAME=$EMAIL
while :; do
  read -r -s -p "New user's password (12+ characters): " PW; echo
  read -r -s -p "Repeat password: " PW2; echo
  [[ "$PW" == "$PW2" && ${#PW} -ge 12 ]] && break
  echo "Passwords differ or are too short; try again."
done
HASH=$(htpasswd -nbBC 10 "" "$PW" | tr -d ':\n'); unset PW PW2
USERID=$(cat /proc/sys/kernel/random/uuid)
cat >> "$ENV" <<ENVEOF
DEX_USER${SLOT}_EMAIL=${EMAIL}
DEX_USER${SLOT}_NAME=${NAME}
DEX_USER${SLOT}_USERID=${USERID}
DEX_USER${SLOT}_HASH='${HASH}'
ENVEOF
sed -e "s/\"dexUserId\":\"[^\"]*\"/\"dexUserId\":\"${USERID}\"/" \
    -e "s/\"operator\":\"[^\"]*\"/\"operator\":\"add-user\"/" \
    -e "s/\"reason\":\"[^\"]*\"/\"reason\":\"Additional full-access user ${SLOT} added by the owner\"/" \
    "$COMPANY" > "$ROOT/state/member-${SLOT}.json"
chmod 644 "$ROOT/state/member-${SLOT}.json"
grep -q "\"dexUserId\":\"${USERID}\"" "$ROOT/state/member-${SLOT}.json" || { echo "could not write member file"; exit 1; }
echo "saved login for $EMAIL; the deploy will now activate it"
