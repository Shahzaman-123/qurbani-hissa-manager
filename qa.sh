#!/usr/bin/env bash
# Live QA for Qurbani Hissa Manager on Cloudflare Workers.
# Usage: qa.sh <base-url>   e.g. qa.sh https://qurbani-hissa-manager.even-barbecue.workers.dev
# Mirrors test-local.mjs checks (a)-(p) against the deployed Worker.
set -u
BASE="${1:-}"
if [ -z "$BASE" ]; then echo "usage: qa.sh <base-url>" >&2; exit 2; fi
BASE="${BASE%/}"
TMP="$(mktemp -d)"
PASS=0; FAIL=0
check() { # check <name> <ok: 0/1> [detail]
  if [ "$2" = "0" ]; then PASS=$((PASS+1)); echo "PASS  $1";
  else FAIL=$((FAIL+1)); echo "FAIL  $1 ${3:-}"; fi
}
has() { grep -q -F "$2" "$1"; }
# Every POST create carries a single-use _idem token issued when its form
# page renders. Pull the token for a given form action out of the page HTML.
idem() { # idem <file> <action> -> token on stdout
  perl -0777 -ne "print \$1 if m{action=\"\Q$2\E\".{0,400}?name=\"_idem\" value=\"([^\"]+)\"}s" "$1"
}

# (a) logged-out access redirects to login
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/dashboard")
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/dashboard")
[ "$CODE" = "302" ] && [[ "$LOC" == */login ]] && OK=0 || OK=1
check "(a) GET /dashboard logged out -> 302 to /login" $OK "got $CODE -> $LOC"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/reports/pl")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(a) GET /reports/pl logged out -> 302" $OK "got $CODE"

# (b) wrong creds -> 401 + exact error, no session
curl -s -D "$TMP/wrong.h" -o "$TMP/wrong.html" -w '%{http_code}' -X POST --data-urlencode "username=organiser" --data-urlencode "password=wrongpass" "$BASE/login" > "$TMP/wrong.code"
WCODE=$(cat "$TMP/wrong.code")
has "$TMP/wrong.html" "Wrong username or password" && [ "$WCODE" = "401" ] && OK=0 || OK=1
check "(b) wrong creds -> 401 + exact error" $OK "got $WCODE"
grep -qi "set-cookie: session=" "$TMP/wrong.h" && OK=1 || OK=0
check "(b) wrong creds -> no session cookie" $OK
grep -qi "wrongpass" "$TMP/wrong.h" && OK=1 || OK=0
check "(b) password never in response headers" $OK

# (c) organiser login -> httpOnly cookie + dashboard
curl -s -c "$TMP/owner.jar" -D "$TMP/owner.h" -o /dev/null -w '%{http_code} %{redirect_url}' -X POST --data-urlencode "username=organiser" --data-urlencode "password=qurbani123" "$BASE/login" > "$TMP/owner.out"
read OCODE OLOC < "$TMP/owner.out"
[ "$OCODE" = "302" ] && [[ "$OLOC" == */dashboard ]] && OK=0 || OK=1
check "(c) organiser login -> 302 to /dashboard" $OK "got $OCODE -> $OLOC"
grep -qi "set-cookie: session=.*httponly" "$TMP/owner.h" && OK=0 || OK=1
check "(c) session cookie is HttpOnly" $OK
[[ "$OLOC" == *qurbani123* ]] && OK=1 || OK=0
check "(c) redirect URL has no password" $OK

# (d) dashboard: 14 modules + money figures
curl -s -b "$TMP/owner.jar" -o "$TMP/dash.html" -w '%{http_code}' "$BASE/dashboard" > "$TMP/dash.code"
DCODE=$(cat "$TMP/dash.code")
[ "$DCODE" = "200" ] && OK=0 || OK=1
check "(d) owner dashboard -> 200, session persists" $OK "got $DCODE"
MISS=""
for m in Dashboard Groups Members Animals Qasai Slaughter "Meat Distribution" "Money & P&L" Donations Madaris Reminders "Reports & Exports" Settings Roles; do
  has "$TMP/dash.html" "$m" || MISS="$MISS [$m]";
done
[ -z "$MISS" ] && OK=0 || OK=1
check "(d) owner sidebar has all 14 modules" $OK "missing:$MISS"
has "$TMP/dash.html" "Rs 874,000" && OK=0 || OK=1
check "(d) dashboard shows collected Rs 874,000" $OK
has "$TMP/dash.html" "Rs 1,092,000" && OK=0 || OK=1
check "(d) dashboard shows total outstanding Rs 1,092,000" $OK
has "$TMP/dash.html" "Rs 36,000" && OK=0 || OK=1
check "(d) dashboard shows donations Rs 36,000" $OK

# (e) money page reconciles
curl -s -b "$TMP/owner.jar" -o "$TMP/money.html" -w '%{http_code}' "$BASE/money" > "$TMP/money.code"
MCODE=$(cat "$TMP/money.code")
[ "$MCODE" = "200" ] && OK=0 || OK=1
check "(e) money page -> 200" $OK "got $MCODE"
for v in "Rs 983,000" "Rs 874,000" "Rs 109,000" "Rs 1,092,000" "Rs 36,000"; do
  has "$TMP/money.html" "$v" && OK=0 || OK=1
  check "(e) money shows $v" $OK
done
has "$TMP/money.html" "Rs -65,000" && OK=0 || OK=1
check "(e) money shows g1 surplus/deficit Rs -65,000" $OK

# (f) member scoping
curl -s -c "$TMP/member.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "username=member" --data-urlencode "password=member123" "$BASE/login" > "$TMP/member.code"
[ "$(cat "$TMP/member.code")" = "302" ] && OK=0 || OK=1
check "(f) member login works" $OK
curl -s -b "$TMP/member.jar" -o "$TMP/mdash.html" "$BASE/dashboard"
has "$TMP/mdash.html" "Al-Rehman Family Cow" && OK=0 || OK=1
check "(f) member dashboard shows own group" $OK
grep -q "Green Town Neighbours" "$TMP/mdash.html" && OK=1 || OK=0
check "(f) member dashboard does NOT show other groups" $OK
grep -q "Rs 874,000" "$TMP/mdash.html" && OK=1 || OK=0
check "(f) member dashboard has NO season money figures" $OK
CODE=$(curl -s -b "$TMP/member.jar" -o /dev/null -w '%{http_code}' "$BASE/money")
[ "$CODE" = "403" ] && OK=0 || OK=1
check "(f) member GET /money -> 403" $OK "got $CODE"
CODE=$(curl -s -b "$TMP/member.jar" -o /dev/null -w '%{http_code}' "$BASE/settings")
[ "$CODE" = "403" ] && OK=0 || OK=1
check "(f) member GET /settings -> 403" $OK "got $CODE"
curl -s -b "$TMP/member.jar" -o "$TMP/mmem.html" "$BASE/members"
has "$TMP/mmem.html" "Ahmed Iqbal" && ! grep -q "Usman Ali" "$TMP/mmem.html" && OK=0 || OK=1
check "(f) member /members shows only self" $OK

# (g) manager scoping
curl -s -c "$TMP/manager.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "username=manager" --data-urlencode "password=manager123" "$BASE/login" > "$TMP/manager.code"
[ "$(cat "$TMP/manager.code")" = "302" ] && OK=0 || OK=1
check "(g) manager login works" $OK
CODE=$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' "$BASE/settings")
[ "$CODE" = "403" ] && OK=0 || OK=1
check "(g) manager GET /settings -> 403" $OK "got $CODE"
CODE=$(curl -s -b "$TMP/manager.jar" -o /dev/null -w '%{http_code}' "$BASE/roles")
[ "$CODE" = "403" ] && OK=0 || OK=1
check "(g) manager GET /roles -> 403" $OK "got $CODE"

# (h) exports are HTML tables, never raw JSON
curl -s -b "$TMP/owner.jar" -o "$TMP/rep-group.html" -w '%{http_code}' "$BASE/reports/group/1" > "$TMP/rep-group.code"
[ "$(cat "$TMP/rep-group.code")" = "200" ] && OK=0 || OK=1
check "(h) group report -> 200" $OK
has "$TMP/rep-group.html" "<table" && has "$TMP/rep-group.html" "Ahmed Iqbal" && has "$TMP/rep-group.html" "Rs 65,000" && OK=0 || OK=1
check "(h) group report is an HTML table with member rows + balance" $OK
grep -q '"season":' "$TMP/rep-group.html" && OK=1 || OK=0
check "(h) group report is NOT raw JSON" $OK
has "$TMP/rep-group.html" "Print / Save as PDF" && OK=0 || OK=1
check "(h) group report has Print button" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/rep-pl.html" "$BASE/reports/pl"
has "$TMP/rep-pl.html" "Rs 1,092,000" && OK=0 || OK=1
check "(h) P&L report shows Rs 1,092,000" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/rep-qasai.html" "$BASE/reports/qasai"
has "$TMP/rep-qasai.html" "Rs 50,000" && OK=0 || OK=1
check "(h) qasai sheet shows Rs 50,000" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/rep-charity.html" "$BASE/reports/charity"
has "$TMP/rep-charity.html" "Fatima Bibi" && has "$TMP/rep-charity.html" "7 kg" && OK=0 || OK=1
check "(h) charity list shows Fatima Bibi 7 kg" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/rep-receipt.html" "$BASE/reports/receipt/1"
has "$TMP/rep-receipt.html" "R-001" && has "$TMP/rep-receipt.html" "Rs 45,000" && OK=0 || OK=1
check "(h) member receipt shows R-001 + Rs 45,000" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/rep-madrasa.html" "$BASE/reports/madrasa"
has "$TMP/rep-madrasa.html" "M-001" && has "$TMP/rep-madrasa.html" "Rs 300,000" && OK=0 || OK=1
check "(h) madrasa report shows M-001 + Rs 300,000" $OK

# (i) chatbot without a Groq key
curl -s -b "$TMP/owner.jar" -o "$TMP/chat.json" -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"message":"how much collected?"}' "$BASE/chat" > "$TMP/chat.code"
[ "$(cat "$TMP/chat.code")" = "200" ] && grep -q '"connected":false' "$TMP/chat.json" && grep -q "Chatbot not connected yet" "$TMP/chat.json" && OK=0 || OK=1
check "(i) chat without key -> connected:false + not-connected message" $OK
grep -q "874,000" "$TMP/chat.json" && OK=1 || OK=0
check "(i) chat without key leaks no money figures" $OK

# (j) CNIC required + group/member create
curl -s -b "$TMP/owner.jar" -o "$TMP/members.html" "$BASE/members"
MTOKEN=$(idem "$TMP/members.html" "/members/new")
[ -n "$MTOKEN" ] && OK=0 || OK=1
check "(j) members page renders a member form token" $OK
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$MTOKEN" --data-urlencode "group_id=1" --data-urlencode "name=QA No CNIC" --data-urlencode "phone=03000000000" --data-urlencode "cnic=123" --data-urlencode "shares=1" --data-urlencode "paid=0" "$BASE/members/new")
[ "$CODE" = "400" ] && OK=0 || OK=1
check "(j) member create with bad CNIC -> 400" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/groups.html" "$BASE/groups"
GTOKEN=$(idem "$TMP/groups.html" "/groups/new")
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$GTOKEN" --data-urlencode "name=QA Test Group" --data-urlencode "animal_type=Goat" --data-urlencode "shares=1" --data-urlencode "share_rate=1000" --data-urlencode "slaughter_date=2027-06-19" --data-urlencode "notes=QA group" "$BASE/groups/new")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(j) new group create -> 302" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/groups2.html" "$BASE/groups"
has "$TMP/groups2.html" "QA Test Group" && OK=0 || OK=1
check "(j) QA Test Group appears in groups list" $OK
QA_GID=$(perl -0777 -ne 'print $1 if m{QA Test Group[\s\S]{0,2000}?/groups/(\d+)/edit}s' "$TMP/groups2.html")
[ -n "$QA_GID" ] && OK=0 || OK=1
check "(j) QA group id extracted ($QA_GID)" $OK
curl -s -b "$TMP/owner.jar" -o "$TMP/members2.html" "$BASE/members"
MTOKEN2=$(idem "$TMP/members2.html" "/members/new")
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$MTOKEN2" --data-urlencode "group_id=$QA_GID" --data-urlencode "name=QA Member" --data-urlencode "phone=03009998888" --data-urlencode "cnic=35202-9998887-1" --data-urlencode "shares=1" --data-urlencode "paid=0" "$BASE/members/new")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(j) member create with valid CNIC -> 302" $OK "got $CODE"

# (k) slaughter conflict: qasai 1 already booked 2027-06-17 07:00
curl -s -b "$TMP/owner.jar" -o "$TMP/slaughter.html" "$BASE/slaughter"
STOKEN=$(idem "$TMP/slaughter.html" "/slaughter/new")
CODE=$(curl -s -b "$TMP/owner.jar" -o "$TMP/slot-block.html" -w '%{http_code}' -X POST --data-urlencode "_idem=$STOKEN" --data-urlencode "group_id=2" --data-urlencode "qasai_id=1" --data-urlencode "slot_day=Day 1" --data-urlencode "slot_date=2027-06-17" --data-urlencode "slot_time=07:00" --data-urlencode "location=QA" "$BASE/slaughter/new")
[ "$CODE" = "400" ] && has "$TMP/slot-block.html" "already booked" && OK=0 || OK=1
check "(k) double-booked qasai slot -> 400 blocked" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/slaughter2.html" "$BASE/slaughter"
STOKEN2=$(idem "$TMP/slaughter2.html" "/slaughter/new")
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$STOKEN2" --data-urlencode "group_id=2" --data-urlencode "qasai_id=2" --data-urlencode "slot_day=Day 2" --data-urlencode "slot_date=2027-06-18" --data-urlencode "slot_time=09:00" --data-urlencode "location=QA ground" "$BASE/slaughter/new")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(k) free slot books -> 302" $OK "got $CODE"

# (l) record payment: Usman Ali (m2) owes Rs 45,000
curl -s -b "$TMP/owner.jar" -o "$TMP/pay.html" "$BASE/members/2/payment"
has "$TMP/pay.html" "Rs 45,000" && OK=0 || OK=1
check "(l) payment page shows balance due Rs 45,000" $OK
PTOKEN=$(idem "$TMP/pay.html" "/members/2/payment")
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$PTOKEN" --data-urlencode "amount=45000" --data-urlencode "method=Cash" --data-urlencode "payment_date=2026-11-25" --data-urlencode "note=QA payment" "$BASE/members/2/payment")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(l) payment record -> 302" $OK "got $CODE"
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$PTOKEN" --data-urlencode "amount=45000" --data-urlencode "method=Cash" --data-urlencode "payment_date=2026-11-25" --data-urlencode "note=QA duplicate" "$BASE/members/2/payment")
[ "$CODE" = "409" ] && OK=0 || OK=1
check "(l) reused payment token -> 409, no duplicate" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/stmt.html" "$BASE/members/2/statement"
[ "$(grep -o "QA payment" "$TMP/stmt.html" | wc -l)" = "1" ] && OK=0 || OK=1
check "(l) statement shows exactly one QA payment" $OK

# (m) double-submit: two rapid identical expense POSTs -> ONE row
curl -s -b "$TMP/owner.jar" -o "$TMP/money2.html" "$BASE/money"
ETOKEN=$(idem "$TMP/money2.html" "/expenses/new")
[ -n "$ETOKEN" ] && OK=0 || OK=1
check "(m) money page renders an expense form token" $OK
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$ETOKEN" --data-urlencode "category=QA Double" --data-urlencode "amount=1234" --data-urlencode "group_id=" --data-urlencode "expense_date=2026-11-25" --data-urlencode "note=double-submit test" "$BASE/expenses/new")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(m) first expense POST -> 302" $OK "got $CODE"
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST --data-urlencode "_idem=$ETOKEN" --data-urlencode "category=QA Double" --data-urlencode "amount=1234" --data-urlencode "group_id=" --data-urlencode "expense_date=2026-11-25" --data-urlencode "note=double-submit test" "$BASE/expenses/new")
[ "$CODE" = "409" ] && OK=0 || OK=1
check "(m) second identical expense POST -> 409" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/money3.html" "$BASE/money"
[ "$(grep -o "QA Double" "$TMP/money3.html" | wc -l)" = "1" ] && OK=0 || OK=1
check "(m) exactly ONE QA Double expense row exists" $OK

# (n) group cancel excludes it from money totals
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/groups/2/cancel")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(n) cancel g2 -> 302" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/dash2.html" "$BASE/dashboard"
grep -q "Green Town Neighbours" "$TMP/dash2.html" && OK=1 || OK=0
check "(n) cancelled group disappears from dashboard" $OK
has "$TMP/dash2.html" "Rs 676,000" && OK=0 || OK=1
check "(n) dues drop to Rs 676,000 after cancel" $OK

# (o) owner-only JSON backup exists (labelled Backup), member blocked
CODE=$(curl -s -b "$TMP/owner.jar" -o "$TMP/backup.json" -w '%{http_code}' "$BASE/settings/backup")
[ "$CODE" = "200" ] && grep -q '"groups"' "$TMP/backup.json" && OK=0 || OK=1
check "(o) owner backup -> 200 JSON with groups" $OK "got $CODE"
CODE=$(curl -s -b "$TMP/member.jar" -o /dev/null -w '%{http_code}' "$BASE/settings/backup")
[ "$CODE" = "403" ] && OK=0 || OK=1
check "(o) member backup -> 403" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/settings.html" "$BASE/settings"
has "$TMP/settings.html" "Download backup (JSON)" && OK=0 || OK=1
check "(o) settings page labels the JSON download as Backup (JSON)" $OK

# (p) reset demo restores the clean figures
CODE=$(curl -s -b "$TMP/owner.jar" -o /dev/null -w '%{http_code}' -X POST "$BASE/settings/reset-demo")
[ "$CODE" = "302" ] && OK=0 || OK=1
check "(p) reset demo -> 302" $OK "got $CODE"
curl -s -b "$TMP/owner.jar" -o "$TMP/dash3.html" "$BASE/dashboard"
has "$TMP/dash3.html" "Rs 874,000" && OK=0 || OK=1
check "(p) after reset: collected Rs 874,000 again" $OK
has "$TMP/dash3.html" "Rs 1,092,000" && OK=0 || OK=1
check "(p) after reset: outstanding Rs 1,092,000 again" $OK
grep -q "QA Test Group" "$TMP/dash3.html" && OK=1 || OK=0
check "(p) after reset: QA Test Group is gone" $OK

echo
echo "$PASS passed, $FAIL failed"
rm -rf "$TMP"
[ "$FAIL" = "0" ]
