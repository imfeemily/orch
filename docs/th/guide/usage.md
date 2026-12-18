# วิธีใช้งาน

## คำสั่ง

```bash
orch run "เพิ่ม endpoint health check"          # รันในโฟลเดอร์ปัจจุบัน
orch run --cwd ~/code/app "แก้ test ที่พัง"
orch run --context lean "แก้ typo ใน README"   # ข้าม hooks, plugins และ skills ระดับผู้ใช้
orch run --team standard "เพิ่ม test ให้ clamp()"   # developer, tester, reviewer (ดู Roles)
orch status                                     # cooldown และงานล่าสุด
orch init                                       # สร้าง ~/.orch/config.yaml ถ้ายังไม่มี
orch daemon start                               # ไม่จำเป็น เพราะเปิดเองเมื่อต้องใช้
orch daemon stop                                # ต้องสั่งหลังแก้ config.yaml
orch usage --since 7d --by model                # ยอดโทเค่นจาก ledger
```

- `orch run` พิมพ์คำตอบสุดท้ายของเอเจนต์ (เอเจนต์ที่ตั้ง `output: text` จะสตรีมสด) และจบด้วย exit code ไม่เป็นศูนย์ถ้าทั้งสองตัวล้ม เมื่อสลับเอเจนต์จะเห็น
  `orch: switched agent, finished with <agent>` ที่ stderr
- `orch status` แสดงแต่ละเอเจนต์เป็น `available` หรือ `cooling down, Nm left` ตามด้วยงานล่าสุด งานที่ใช้ model จาก rule จะมีชื่อ model ในวงเล็บเหลี่ยม
- สถานะอยู่ที่ `~/.orch/state.json` (cooldown และงานล่าสุด 50 รายการ) เปลี่ยนโฟลเดอร์ด้วย `ORCH_HOME`

รายการคำสั่งทั้งหมดสร้างจากโค้ดโดยตรง ดูที่ [CLI reference](/reference/cli)

## Roles

รันงานผ่าน role เฉพาะทางแทนการเรียกครั้งเดียวแบบทั่วไป `orch run` ธรรมดาไม่เปลี่ยน

```bash
orch run --role reviewer "review the last commit"             # role เดียว
orch run --team standard "เพิ่ม test ให้ clamp()"             # ทีมที่ตั้งชื่อไว้
orch run --roles developer,tester "แก้บั๊กใน parser.ts"       # รายการของคุณ ตามลำดับ
orch run --team standard --dry-run "เพิ่ม test ให้ clamp()"   # แสดงแผน ไม่เสียโทเค่น
orch run --auto "แก้ typo ใน README"                          # เลือก role ให้ (ดู Roles)
orch explain "แก้ typo ใน README"                             # --auto จะเลือก role อะไร เพราะอะไร
```

- `--role`, `--roles` และ `--team` ใช้ร่วมกันไม่ได้ ส่วน `--dry-run`, `--require-codex` และ `--keep-going` ใช้ได้เมื่อมีตัวใดตัวหนึ่งข้างต้นเท่านั้น ถ้าไม่มี orch จะปฏิเสธแทนการเมิน
- `--auto` เลือก role จาก prompt (ไม่เรียก model) ส่วน `--no-auto` ปิด `auto.enabled` ในรันเดียว `--auto` ใช้ร่วมกับ `--role`, `--roles` หรือ `--team` ไม่ได้ และ `orch explain "<prompt>"` แสดงการเลือกโดยไม่รัน
- `--dry-run` แสดง role เอเจนต์ของมัน และจำนวนการเรียก model โดยไม่รันอะไร
- `--require-codex` หยุดก่อนเริ่มเมื่อมี role ที่ต้องใช้ Codex และ Codex ไม่พร้อม ถ้าไม่ใส่ role นั้นจะถูกข้าม
- `--keep-going` รัน role ที่เหลือต่อหลังมี role ล้ม ค่าเริ่มต้นทีมจะหยุด
- `--only claude` หรือ `--only codex` รันงานกับเอเจนต์ตัวเดียว (single mode) orch จัดงานเป็น tier **small**, **medium** หรือ **large** ด้วยคีย์เวิร์ด (ไม่เรียก model) แล้วใช้ model และ effort ของเอเจนต์นั้นตาม tier ไม่มี failover ถ้าล้มหรือติด cooldown จะรายงานตามจริง ใช้ร่วมกับ `--role`, `--roles`, `--team`, `--auto` หรือ `--dry-run` ไม่ได้ `orch explain --only claude "<prompt>"` แสดง tier และ model โดยไม่รัน ดู [Tiers](/th/guide/configuration#tiers-single-agent-mode)
- `--` ปิดส่วน option: ทุกอย่างหลังจากนั้นคือ prompt แม้เป็นคำที่ขึ้นต้นด้วย `--` (`orch run -- "explain what --force does"`)
- การรันแบบ team พิมพ์ความคืบหน้าหนึ่งบรรทัดต่อ role ที่ stderr (`orch: developer: started (claude)`, `orch: developer: ok`) คำตอบยังไปที่ stdout
- `--sequential` รันทีละ role โดยค่าเริ่มต้น role อ่านอย่างเดียวที่อยู่ติดกัน (เช่น `reviewer` กับ `security`) รันขนานกัน ซึ่งประหยัดเวลาแต่ไม่ประหยัดโทเค่น

ดู [Roles](/th/guide/roles) สำหรับหน้าที่ของแต่ละ role, handoff และไฟล์ที่บันทึก

## Editor และแอปแชท

```bash
orch mcp-config vscode --write   # หรือ cursor, claude-desktop; ถ้าไม่ใส่ --write จะแค่พิมพ์
```

`orch mcp-config <vscode|cursor|claude-desktop>` พิมพ์ entry ของ MCP และไฟล์ที่ต้องใส่ `--write` เพิ่มให้โดยไม่แตะ server อื่น ดู [Editor และแอปแชท](/th/guide/editors)

## การใช้งานและค่าใช้จ่าย

orch บันทึกทุก attempt ของเอเจนต์ลง `~/.orch/usage.jsonl` (เก็บ 90 วัน) และอ่านจำนวนโทเค่นจาก JSON output ของเอเจนต์

```bash
orch usage                         # 24 ชั่วโมงล่าสุด แยกตามเอเจนต์
orch usage --since 7d --by model   # 7 วันล่าสุด แยกตาม model
orch usage --by context            # เทียบ context preset
orch usage --by role               # ต้นทุนของแต่ละ role
```

- `tasks` นับจำนวนงานที่ต่างกัน (failover ยังนับเป็นงานเดียว และการรัน team ทั้งชุดนับเป็นหนึ่งงาน) ส่วน `tokens` รวมทุก attempt ของงานเหล่านั้น รวมครั้งที่ล้มก่อน failover
- ตัวเลขโทเค่นคือ *billable tokens*: input ที่ไม่รวม cache read บวก output (reasoning รวมอยู่ใน output แล้ว) เป็นค่าประมาณไว้ติดตามโควต้า ไม่ใช่การนับของผู้ให้บริการ
- Claude รายงานค่าใช้จ่ายเป็น USD ด้วย ส่วน Codex รายงานเฉพาะโทเค่น
- `orch status` แสดงยอด 24 ชั่วโมงล่าสุดต่อเอเจนต์ และผลของ MCP `orch_run` ปิดท้ายด้วย `tokens=<n>` (โทเค่นที่คิดเงินได้ของทุก attempt)
- เอเจนต์ถูกเรียกในโหมด JSON (`--output-format json` ของ Claude, `--json` ของ Codex) ดังนั้น `orch run` จะพิมพ์เฉพาะคำตอบสุดท้ายหนึ่งครั้งเมื่อเอเจนต์ทำงานเสร็จ

## จาก Claude Code และ Codex (MCP)

```bash
claude mcp add orch -- orch-mcp
codex mcp add orch -- orch-mcp
```

ถ้า Codex ของคุณไม่มี `codex mcp add` ให้เพิ่มใน `~/.codex/config.toml`:

```toml
[mcp_servers.orch]
command = "orch-mcp"
tool_timeout_sec = 1800   # ค่าเริ่มต้นของ Codex สั้นเกินไปสำหรับงานจริง
```

Tools:

- `orch_run({ prompt, cwd?, context?, role?, roles?, team?, auto?, dryRun?, requireCodex?, keepGoing? })` รันงานและคืนผลของเอเจนต์ ตามด้วยบรรทัด `[orch] status=... agent=... failedOver=...` ค่า `cwd` ต้องเป็นโฟลเดอร์ที่มีอยู่จริง
- `orch_status()` คืน cooldown และงานล่าสุดเป็น JSON

การยกเลิกคำสั่งจะหยุดเอเจนต์ที่กำลังรันด้วย

## งานหนึ่งงานทำงานอย่างไร

1. **เลือก:** rule แรกที่ `match` ตรงกับ prompt เลือกเอเจนต์ (และ `model`/`effort`) ถ้าไม่ตรงใช้ `defaultAgent` ข้ามเอเจนต์ที่พักอยู่
2. **รัน:** เอเจนต์เริ่มแบบ headless (`claude -p`, `codex exec`) ในโฟลเดอร์เป้าหมาย
3. **สลับหนึ่งครั้ง:** ถ้าออกด้วยค่าไม่เป็นศูนย์ ส่งให้อีกตัว เฉพาะเจอ rate limit เท่านั้นที่ตัวแรกถูกพัก จนถึงเวลา reset ในข้อความ (ถ้ามี) ไม่งั้นใช้ `defaultCooldownSec` ส่วน login หมดอายุจะบอกวิธีแก้และไม่พัก
4. **ส่งต่อแบบประหยัด:** เอเจนต์ตัวที่สองได้ prompt เดิมและ `git status` แนบ diff เต็มเมื่อไม่เกิน 4000 ตัวอักษร ถ้าใหญ่กว่านั้นแนบ `git diff --stat` ให้เอเจนต์อ่านไฟล์เอง และขอสรุปจากตัวแรกเฉพาะเมื่อมันล้มธรรมดา
5. **กันวนซ้ำ:** เอเจนต์ที่ orch เรียกจะเรียก orch ซ้ำไม่ได้ (`ORCH_DEPTH`)

## เมื่อส่งงานพร้อมกัน

daemon เดียวกันจะรันงานทีละคำขอตามลำดับที่ได้รับในแต่ละ Git checkout เช่น CLI ที่เปิดจากโฟลเดอร์หลักและ MCP ที่ทำงานในโฟลเดอร์ย่อยจะใช้คิวเดียวกัน ส่วนคนละ checkout ทำงานพร้อมกันได้ หากอยู่นอก Git ระบบใช้ตำแหน่งจริงของโฟลเดอร์ทำงานเป็นตัวแบ่งคิว

ระหว่างรอให้เปิดการเชื่อมต่อไว้ หากตัดการเชื่อมต่อระบบจะข้ามงานนั้น การดูสถานะและ dry run ทำได้ทันที คำขอแยกกันที่อ่านอย่างเดียวก็เข้าคิวด้วย แต่ role ภายในทีมเดียวกันยังทำงานขนานได้ตามเดิม คิวนี้ไม่ป้องกันการแก้ไฟล์จาก daemon อื่นหรือโปรแกรมภายนอก

## งานเบื้องหลัง (Node 22.13 ขึ้นไป)

หลังอัปเกรดให้เริ่ม daemon ใหม่ ใช้ `orch run --background --request-id ticket-42 "ตรวจโค้ด"` เพื่อรับ ID งาน การส่งคำขอเดิมพร้อมคีย์เดิมจะคืน ID เดิม ดู 100 งานล่าสุดด้วย `orch jobs` ดูเหตุการณ์และผลด้วย `orch logs ID` ติดตามด้วย `orch attach ID` ยกเลิกด้วย `orch cancel ID` ปิดหน้าต่างแล้วงานยังทำต่อ

ใช้ `orch continue ID "เพิ่มเทสต์"` หรือ `orch resume ID` ในโฟลเดอร์เดิมเพื่อเริ่มงานใหม่พร้อมข้อความบางส่วนจากสี่รอบล่าสุด ระบุ agent และ role ใหม่ตามต้องการ หาก daemon ล่ม ให้ตรวจไฟล์ก่อนทำต่อ ระบบจะระบุงานค้างเป็น interrupted และไม่รันซ้ำเอง การปิด daemon ตามปกติจะรองานเบื้องหลังให้จบ

MCP รองรับ background และ requestId ใน orch_run รวมถึง orch_jobs และ orch_inspect ทุก client ที่ใช้ daemon เดียวกันอ่านงานที่บันทึกได้ ระบบเก็บคำสั่ง คำตอบ และข้อมูลการเรียก agent ใน orch.db ใต้ ORCH_HOME โดยไม่ลบอัตโนมัติ การปิดบังข้อมูลลับทำได้บางรูปแบบเท่านั้น ระวังอย่าให้มีข้อมูลลับในคำสั่งหรือผลลัพธ์

## ย้อนการแก้ไข

ใช้ `orch run --checkpoint "แก้ไฟล์เดิม"` ที่ราก Git ที่สะอาดเพื่อเริ่มงานเบื้องหลัง ดูสิ่งที่แก้ด้วย `orch diff ID` หรือ `orch rollback ID` ก่อนใช้ `orch rollback ID --apply` ปิดโปรแกรมอื่นที่อาจเขียนไฟล์ก่อน ระบบตรวจ HEAD และ hash ของ diff ซ้ำ ไฟล์ใหม่ ไฟล์ staged ไฟล์ลบ ไบนารี หรือการแก้หลังจบงานอาจทำให้ย้อนกลับไม่ได้ ระบบไม่คุ้มครองไฟล์ ignored ควรสำรองงานแยกต่างหาก เมื่อสลับ agent จะส่งสถานะก่อนและหลังพร้อมปิดบังข้อมูลลับบางรูปแบบในบริบทที่สร้างเพิ่ม

## Workflow ที่อนุมัติ

บันทึกตัวอย่างใน `$ORCH_HOME/workflows.json` โดยเปลี่ยน cwd เป็นตำแหน่งจริงของโปรเจกต์ที่ไว้ใจ แล้วใช้ `orch workflow feature "เพิ่มเทสต์"`

```json
{"feature":{"cwd":"/absolute/project","steps":["architecture","developer"],"checks":[["npm","test"]],"repairs":1,"maxTokens":50000}}
```

แต่ละ role จะได้รับคำตอบก่อนหน้า ระบบรันคำสั่งตรวจตามลำดับโดยไม่ผ่าน shell จำกัดคำสั่งละสองนาที หากไม่ผ่านจะส่งผลท้ายสุด 6,000 ตัวอักษรให้ role สุดท้ายแก้ตามจำนวน repairs เลือกเฉพาะคำสั่งที่ไว้ใจ เพราะ agent อาจเปลี่ยน script ได้ ค่า maxTokens จะหยุดรอบถัดไปเมื่อถึงงบหรือไม่มีข้อมูลการใช้ token แต่จำกัดการเรียกครั้งเดียวไม่ได้ ระบบตัดสินจาก exit code จึงควรใช้คำสั่งที่ล้มเหลวเมื่อไม่มีเทสต์

## ติดตามงาน

เปิด Terminal ในโฟลเดอร์โปรเจกต์ แล้วสั่งให้เอเจนต์ตรวจว่าขั้นตอนชำระเงินเสี่ยงสร้างคำสั่งซื้อซ้ำหรือไม่ ตัวอย่างนี้เรียกเอเจนต์จริงและอาจใช้โทเคน หากมีงานเบื้องหลังอยู่แล้ว ให้รันเฉพาะ `orch ui` ได้เลย

```bash
JOB_ID=$(orch run --background --role reviewer "ตรวจขั้นตอนชำระเงินว่ามีโอกาสสร้างคำสั่งซื้อซ้ำหรือไม่")
echo "$JOB_ID"
orch ui
```

เปิด URL ส่วนตัวที่ `orch ui` แสดงในเบราว์เซอร์บนเครื่องเดียวกัน หน้านี้ใช้ดูข้อมูลอย่างเดียว แสดงงานเบื้องหลังล่าสุดสูงสุด 100 งาน และอัปเดตทุก 3 วินาที

![หน้าจอ orch ui เมื่อกางรายละเอียดงานที่ Claude ติดข้อจำกัดแล้ว Codex ทำต่อจนสำเร็จ](/img/orch-ui.png)

*ภาพหน้าจอจากข้อมูลจำลอง* ในภาพ งานที่ขึ้นต้นด้วย `c1567465` มีสถานะ **completed** แม้เอเจนต์ตัวแรกจะทำไม่สำเร็จ ลองตรวจงานของคุณตามขั้นตอนนี้

1. วาง ID ที่ได้จาก `echo` ในช่อง **Search by job ID or agent** หรือพิมพ์ชื่อเอเจนต์ เช่น `codex`
2. เลือก **completed** ในเมนู **All statuses** เพื่อดูงานที่สำเร็จ หรือเลือก **failed** เพื่อหางานที่ล้มเหลว
3. กด **Job ID** เพื่อดูแต่ละครั้งที่เรียกเอเจนต์ ตัวอย่างนี้ Claude แจ้ง `limited` หลัง 2.2 วินาที จากนั้น Codex ทำต่อจนได้ผล `ok` ใช้เวลา 18.4 วินาที และรายงานการใช้ 2,150 โทเคน

กด Ctrl+C เพื่อปิดหน้าติดตาม งานที่กำลังรันจะทำต่อ ใน Terminal เดิมใช้ `orch attach "$JOB_ID"` เพื่อติดตามและอ่านคำตอบสุดท้าย หรือ `orch logs "$JOB_ID"` เพื่อดูข้อมูลที่บันทึกไว้

## เลือก agent ตามสถิติ

`orch run --adaptive --no-auto "งาน"` เปิดการบันทึกงานเบื้องหลังและปรับ agent เริ่มต้นสำหรับงานปกติ กฎและ cooldown ยังมีผล ดูเหตุผลจาก `orch logs ID` ระบบใช้การเรียก agent ที่จบแล้วสูงสุด 100 ครั้งในโฟลเดอร์นี้ ต้องมีอย่างน้อย 5 ครั้งต่อ agent และอัตราสำเร็จต่างกันอย่างน้อย 10 จุดเปอร์เซ็นต์ สถิตินี้วัดผลการเรียก CLI เท่านั้น ไม่ยืนยันว่าโค้ดผ่านเทสต์

ใช้ `orch continue ID --native "งาน"` กับงานปกติที่ปิด auto และใช้ argument มาตรฐาน เมื่อเลือก agent เดิมระบบจะใช้ UUID ที่บันทึกไว้ หากเปลี่ยน agent จะใช้ประวัติแบบย่อแทน ต้องมี CLI ที่รองรับ และ session เดิมอาจมีข้อมูลสำคัญ

## อัปเกรดจาก 0.4

รองานเดิมจบแล้วสั่ง `orch daemon stop` ก่อนเปลี่ยนเวอร์ชัน ใช้ Node 22.13 ขึ้นไปและ ORCH_HOME เดิม ขณะไม่มีงานรันสามารถใช้ `orch migrate` เพื่อสำรอง state.json และ usage.jsonl ใน legacy-backup และเก็บข้อมูลในตาราง legacy ของ SQLite ครั้งเดียว ไฟล์เดิมยังใช้ดูสถานะและสถิติ ข้อมูลเก่าแยกจากงานเบื้องหลังและไม่ได้ปิดบังข้อความลับ ให้สำรองทั้งสามไฟล์ก่อนย้อนเวอร์ชัน

กด ID งานในหน้าติดตามเพื่อดูแต่ละ attempt เวลาและ token ที่รายงาน MCP รองรับ `orch_resume` พร้อม id, cwd และ prompt และ `orch_cancel` พร้อม id และ confirm=true เมื่อยืนยัน

เมื่อเกิดข้อผิดพลาดทั่วไป orch ขอรายงานสั้นแยกงานที่เสร็จ งานค้าง ข้อจำกัด การตัดสินใจ วิธีที่ล้มเหลว เทสต์ และขั้นตอนถัดไป โดยใช้ UUID ของ session เมื่อมีและใช้คำสั่งสรุปมาตรฐาน ข้อมูลนี้ยังไม่ได้ยืนยัน

ยกเลิกงานในคิวได้ทันที โดยงานถัดไปยังต้องรอให้งานที่กำลังรันอยู่จบก่อน

## แบ่งงานระหว่าง Claude และ Codex

Codex รับหน้าที่สร้างและแก้ภาพ เขียนโค้ด และเขียนเทสต์ ส่วน Claude วางสถาปัตยกรรม รีวิวการเปลี่ยนแปลง และตรวจความปลอดภัย ทีม `standard` จึงใช้ Codex → Codex → Claude ปรับเอเจนต์แต่ละบทบาทได้ด้วย `roles.<ชื่อ>.agent` บทบาททั่วไปสลับเอเจนต์ได้ ส่วน `designer` ที่มากับระบบต้องใช้ Codex ที่เปิดสร้างภาพไว้

```bash
orch explain "ทำโลโก้แล้วใส่ในหน้าเว็บ"
orch run --role designer "สร้างโลโก้ร้านกาแฟพื้นหลังโปร่งใส"
orch run --auto --require-codex "ทำโลโก้แล้วใส่ในหน้าเว็บ"
orch run --team standard --dry-run "แก้ยอดรวมตอนชำระเงิน"
```

คำสั่ง CLI หรือ MCP ปกติที่ขอสร้างหรือแก้รูปชัดเจนทั้งภาษาไทยและอังกฤษจะเลือก designer ได้แม้ไม่ได้เปิด auto งานภาพอย่างเดียวเรียก designer ครั้งเดียว งานผสมจะกันที่ให้ designer ก่อนเมื่อจำกัดจำนวน role แล้วส่งตำแหน่งไฟล์ที่สร้างจริงให้ขั้นถัดไป รูปอยู่ใน `.orch/runs/<runId>/assets/designer/` ใช้ `--require-codex` เพื่อหยุดงานผสมหากตรวจพบว่าทำภาพไม่ได้ตอนวางแผน

ระบบเลือกจากคำสำคัญ หากคำสั่งกำกวมให้ระบุ `--role designer` ใช้ `--no-auto` เพื่อให้เลือกตามกฎปกติ หรือ `--only` เพื่อระบุเอเจนต์ การเลือก role หรือทีมเองมีผลก่อนเสมอ designer มีสิทธิ์เขียนไฟล์ในโปรเจกต์ จึงควรตรวจ diff หลังรัน

## เลือก AI ให้แต่ละขั้น

เริ่มที่โฟลเดอร์หลักของโปรเจกต์ ใช้ไฟล์ design ใน repo และเปลี่ยนคำสั่งตรวจให้ตรงกับโปรเจกต์ ตัวอย่างนี้ใช้ Claude และ Codex ที่รองรับในตัว

```bash
git switch -c feature/cart
orch workflow cart --setup architecture=claude,developer=codex,tester=codex,reviewer=claude --check "npm run build" --check "npm test"
orch workflow cart --dry-run
orch workflow cart --start-with codex "ทำตาม docs/cart.md เพิ่มเทสต์กรณีตะกร้าว่าง ข้อมูลผิด และสั่งซื้อสำเร็จ"
git status --short
git add -- src/cart.ts test/cart.test.ts
git diff --cached
orch workflow cart --ship feature/cart "feat: implement cart" --push
```

ตรวจงานและเปลี่ยนชื่อไฟล์ก่อน stage เสมอ คำสั่ง --ship แยกจากการรัน AI และรัน checks ที่บันทึกไว้ซ้ำแม้ไม่ได้รัน AI มาก่อน ต้องมีงานที่ stage แล้ว ไม่มีไฟล์ค้างหรือไฟล์ untracked ระบบปฏิเสธ main, master, detached HEAD, branch ที่ชื่อไม่ตรง และการเปลี่ยนไฟล์ระหว่างตรวจ ตัด --push ออกเพื่อ commit ในเครื่อง การ push ไปยัง branch ชื่อเดิมบน origin ไม่ใช้ force หาก push ล้มเหลว commit ยังอยู่ในเครื่อง ใช้กับ repo ที่เชื่อถือได้และไม่มีใครแก้พร้อมกัน ตรวจสิทธิ์ของ worker และ scripts เพราะ agent และ hooks อาจเรียก Git เองได้

ใช้ `--start-with` เพื่อเปลี่ยนเฉพาะขั้นแรก และ `--` ก่อนข้อความที่ขึ้นต้นเหมือน flag เรียก CLI จาก terminal ของ AI ตัวใดก็ได้ หรือเชื่อม `orch-mcp` แบบ stdio แล้วเรียก `orch_run` ตามนี้ เมื่อพร้อมรันให้เปลี่ยน dryRun เป็น false

```json
{"workflow":"cart","startWith":"cursor","cwd":"/absolute/project","prompt":"ทำตาม docs/cart.md พร้อมเพิ่มเทสต์","dryRun":true}
```

ดูตัวอย่างด้วย `orch mcp-config vscode` สำหรับ Copilot ใน VS Code, `orch mcp-config copilot` สำหรับ Copilot CLI, `orch mcp-config cursor` หรือ `orch mcp-config antigravity` ตรวจ path ตามเวอร์ชันก่อนเติม `--write` ส่วน Claude และ Codex ใช้ `claude mcp add orch -- orch-mcp` หรือ `codex mcp add orch -- orch-mcp` สำหรับ Grok ให้ใช้ client ที่เข้าถึง terminal หรือ stdio MCP ในเครื่องได้ แชตบนเว็บที่ไม่มีเครื่องมือในเครื่องจะเข้าถึง repo ไม่ได้

ลงทะเบียน AI ภายนอกด้วย `orch worker` ตาม[คู่มือตั้งค่า](./configuration.md) แล้วลอง `orch workflow mixed --setup developer=cursor,tester=copilot,reviewer=grok --check "npm test"` และ `orch workflow mixed --start-with antigravity --dry-run`
