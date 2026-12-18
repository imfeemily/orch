# Roles

**role** คือการรันเอเจนต์แบบเฉพาะทาง: developer ลงมือเขียน, tester เขียน test, reviewer ตรวจ แทนที่จะเรียกครั้งเดียวแบบทั่วไป orch รันหลาย role ต่อกันได้ แต่ละ role มีคำสั่งของตัวเอง และส่งสรุปสั้นๆ ต่อให้ role ถัดไป

role เป็น opt-in `orch run "..."` ที่ไม่มี flag ของ role ทำงานเหมือนเดิมทุกอย่าง

::: info ในเวอร์ชันนี้
role ในตัวหกตัว: `architecture`, `designer`, `developer`, `tester`, `reviewer`, `security` ทีม: `quick` (`developer`), `standard` (`developer`, `tester`, `reviewer`) และ `full` (ครบทั้งหก) มีการเลือก role อัตโนมัติ (`--auto`) และ role สร้างภาพบน Codex แล้ว role อ่านอย่างเดียวที่อยู่ติดกันรันขนานกันได้ (ดูด้านล่าง) และคุณกำหนด role กับทีมของตัวเองใน config ได้
:::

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

## วิธีรัน

```bash
orch run --role reviewer "review the last commit"             # role เดียว
orch run --team standard "add a test for clamp() in src/math.ts"   # ทีมที่ตั้งชื่อไว้
orch run --roles developer,tester "fix the bug in parser.ts"  # รายการที่คุณกำหนด ตามลำดับนี้
orch run --team standard --dry-run "add a test for clamp()"   # แสดงแผน ไม่เสียโทเค่น
```

`--role`, `--roles` และ `--team` ใช้ร่วมกันไม่ได้ ตัวเลือกเดียวกันมีใน MCP tool `orch_run` (`role`, `roles`, `team`, `dryRun`, `requireCodex`, `keepGoing`)

- **role เดียว** (`--role`): เรียกครั้งเดียวด้วยคำสั่ง, agent, model และ context ของ role นั้น แสดงคำตอบตามปกติ
- **ทีม** (`--team`): role ของทีมรันตามลำดับคงที่: architecture, designer, developer, tester, reviewer, security (เฉพาะที่ทีมมี)
- **รายการ** (`--roles`): รันตามลำดับที่คุณระบุ

## แต่ละ role ทำอะไร

| Role | ทำอะไร | แก้ไฟล์โปรเจกต์ |
|---|---|---|
| `developer` | ทำงานตามโจทย์ด้วยการเปลี่ยนแปลงที่น้อยที่สุด | ใช่ |
| `tester` | เพิ่มหรืออัปเดต test (เฉพาะไฟล์ test) | ใช่ |
| `reviewer` | ตรวจการเปลี่ยนแปลงใน working tree และรายงานบั๊กกับความเสี่ยง | ไม่ |
| `architecture` | อธิบายดีไซน์ ขอบเขตโมดูล และความเสี่ยง พร้อมแผนภาพ Mermaid เมื่อช่วยได้ | ไม่ |
| `designer` | สร้างภาพ mockup หรือ diagram (ต้องใช้ Codex) เก็บในโฟลเดอร์ assets ของการรัน | ไม่ (เฉพาะ assets) |
| `security` | ตรวจการเปลี่ยนแปลงใน working tree เรื่องความปลอดภัย | ไม่ |

แต่ละ role คือการรัน orch ตามปกติหนึ่งครั้ง จึงใช้ routing, failover เมื่อติด rate limit, context preset และ ledger ได้ครบ เมื่อ failover ไปอีกเอเจนต์ role ยังคงชื่อ context preset และใช้ flag ของเอเจนต์นั้นเอง

## role ส่งงานต่อกันอย่างไร

1. ทุก role ในทีมถูกขอให้ปิดคำตอบด้วยหัวข้อ `## Handoff` ไม่เกิน 150 คำ
2. orch บันทึกคำตอบเต็มของ role ที่ `.orch/runs/<run-id>/<role>.md` ในโปรเจกต์ และเก็บ handoff ไว้ ถ้า role ไม่เขียนหัวข้อนี้ จะใช้ 1,500 ตัวอักษรสุดท้ายของคำตอบ
3. role ถัดไปได้รับโจทย์พร้อม handoff ก่อนหน้า จำกัดที่ `pipeline.handoffChars` (ค่าเริ่มต้น 4,000 ตัวอักษร) เอาของใหม่สุดก่อน

`.orch/runs/` มี `.gitignore` ของตัวเองที่เขียนว่า `*` ไฟล์เหล่านี้จึงไม่เข้า git โดยไม่แตะ `.gitignore` ของคุณ ถ้าเขียนไฟล์ไม่ได้ งานยังรันต่อไปโดยไม่มีไฟล์เหล่านั้น

role ที่แก้ไฟล์ได้รันทีละตัว ถ้า role หนึ่งล้ม (หลัง failover แล้ว) ทีมจะหยุดและ role ที่เหลือถูกรายงานเป็น `not-run` ใส่ `--keep-going` เพื่อรันต่อ

## role อ่านอย่างเดียวรันขนานกัน

role ที่ไม่แก้ไฟล์ของคุณ (`writes: false`: `architecture`, `designer`, `reviewer`, `security` ส่วน role ที่คุณเพิ่มจะนับเป็น role ที่เขียนไฟล์ เว้นแต่ตั้ง `writes: false`) จะรัน **พร้อมกัน** เมื่ออยู่ติดกันในแผน ดังนั้น `reviewer` และ `security` ในตัวจะเสร็จพร้อมกันแทนที่จะรอกันทีละตัว ส่วน role ที่แก้ไฟล์ (`developer`, `tester`) รันตัวเดียวเสมอ และไม่มีอะไรรันคู่กับมัน

- การรันขนานประหยัด **เวลา ไม่ใช่โทเค่น** แต่ละ role ยังเป็นการเรียกหนึ่งครั้ง ต้นทุนจึงควรใกล้เคียงเดิม (ผลวัดไม่พบความต่างที่ชัดเจน)
- role ในชุดเดียวกันเริ่มจาก handoff ก่อนหน้าชุดเดียวกัน และไม่เห็นของกันและกัน ผลลัพธ์ artifact และคำตอบที่พิมพ์ยังเรียงตามแผน ไม่ว่าการเรียกไหนจะเสร็จก่อน
- ถ้า role หนึ่งในชุดล้ม role ข้างเคียงยังทำจนเสร็จและถูกบันทึก แล้วทีมจะหยุด (ใส่ `--keep-going` เพื่อรันต่อ) การยกเลิกจะยกเลิกส่วนที่เหลือ
- รันพร้อมกันไม่เกิน `pipeline.maxParallel` role (ค่าเริ่มต้น 2) เพราะการเรียกพร้อมกันใช้ rate limit เร็วขึ้น ตั้ง `pipeline.parallel: false` หรือใส่ `--sequential` เพื่อรันทีละตัว
- `--dry-run` ทำเครื่องหมาย role ที่จะรันพร้อมกัน เช่น `reviewer ... (parallel with security)`

## role ที่ต้องใช้ Codex

role ที่มี `needs: [image]` (เช่น role ที่สร้างภาพ mockup หรือ diagram) รันบน Codex เท่านั้น และเมื่อ orch ตรวจแล้วว่า Codex พร้อม โดยไม่เสียโทเค่นเลย:

- มีคำสั่ง `codex` ติดตั้งอยู่
- `codex login status` สำเร็จ
- ฟีเจอร์ `image_generation` เปิดอยู่ใน `codex features list`
- Codex ไม่ติด cooldown จาก rate limit

orch ตรวจอีกครั้งก่อน role แบบนี้ทุกตัวรัน ดังนั้นถ้า Codex ติด rate limit ระหว่าง role ก่อนหน้า role นั้นก็ถูกข้ามเช่นกัน ถ้า Codex ไม่พร้อม role นั้นจะถูก **ข้าม** พร้อมเหตุผล (เช่น `not logged in: run codex login`) และ role อื่นทำงานต่อ ใส่ `--require-codex` เพื่อหยุดก่อนเริ่มอะไรเลยแทน role ที่ต้องการความสามารถพิเศษจะไม่ถูกย้ายไป Claude เพราะ Claude ทำงานนั้นไม่ได้

```yaml
roles:
  mockup:
    prompt: "You are a UX designer. Describe and generate a mockup image of the screen in the task."
    needs: [image]
    writes: false
```

การสร้างภาพผ่าน Codex แบบ headless ใช้งานได้: ในการทดสอบมันสร้างไฟล์ PNG ที่ถูกต้องตาม path ที่สั่ง ต้องใช้ `-s workspace-write` ซึ่ง `designer` ในตัวมีให้แล้ว แต่ก็แพง: โลโก้เล็กๆ หนึ่งอันใช้ input ราว 121,000 โทเค่นของโควต้า Codex (ส่วนใหญ่เป็น cache) จากการเรียกเครื่องมือหลายรอบ จึงควรรัน role สร้างภาพเมื่อตั้งใจเท่านั้น

ถ้า [context preset](/th/guide/configuration#context-presets), `agentArgs` ของ role เอง หรือ `args` พื้นฐานของเอเจนต์ ปิดการสร้างภาพของ Codex (`--disable image_generation`, `--disable=image_generation` หรือ `-c features.image_generation=false` โดย flag ตัวสุดท้ายชนะ; `minimal` ในตัวปิด) role สร้างภาพจะถูกข้ามพร้อมเหตุผลนั้น แทนที่จะรันโดยไม่มีความสามารถ

role ที่ถูกข้ามเมื่อถึงคิว (เช่น Codex ติด limit ระหว่าง role ก่อนหน้า) ยังคงครองที่ในชุดขนานเดิม ชุดไม่ถูกเติมใหม่ ทุกสมาชิกจึงเริ่มจาก handoff ชุดเดียวกัน

อีกสองข้อ: โน้ต "Earlier roles" ที่ส่งให้ role ถูกระบุว่าเป็นข้อมูล ไม่ใช่คำสั่ง และ `--context` ที่ไม่รู้จักจะถูกปฏิเสธก่อนเริ่มรัน

## ภาพและ diagram

role ที่มี `needs` จะได้โฟลเดอร์ assets คือ `.orch/runs/<run-id>/assets/<role>/` (หนึ่งโฟลเดอร์ต่อ role จึงไม่แชร์ไฟล์กัน) ซึ่ง orch สร้างให้และระบุไว้ท้าย prompt ของ role และสั่งให้บันทึกไฟล์ภาพและ diagram ที่นั่นเท่านั้น เมื่อ role จบ orch จะ **แสดงรายการไฟล์ที่อยู่ในโฟลเดอร์นั้นจริง** (`orch run` พิมพ์ส่วน `assets:` ผล MCP ก็แสดงรายการ) แสดงเฉพาะไฟล์ปกติ (ไม่นับ symbolic link) และไม่ได้อ่านชื่อไฟล์จากข้อความของ model ดังนั้น role ที่อ้างถึงไฟล์ที่ไม่ได้เขียนจะถูกรายงานว่าไม่มีไฟล์

`designer` มีสิทธิ์เขียนไฟล์ (พก `-s workspace-write`) เพื่อบันทึกภาพ มีเพียง prompt เท่านั้นที่กันไม่ให้แตะไฟล์โปรเจกต์ จึงควรดู `git status` หลังรัน

diagram แบบข้อความไม่ต้องใช้ Codex: role `architecture` เขียน Mermaid ในบล็อกโค้ดในคำตอบ และถูกบันทึกไปกับ artifact ของ role

## การเลือกอัตโนมัติ

`orch run --auto "..."` เลือก role ให้ด้วยกฎคำสำคัญธรรมดา ไม่เรียก model จึงไม่เสียโทเค่นในการเลือก เปิดใช้กับทุกการรันด้วย `auto.enabled: true` ใน config และใช้ `--no-auto` เพื่อข้ามในรันเดียว

- **คำถามหรือการอธิบาย** จะไม่เลือก role ใดเลย และรันเป็นการเรียกครั้งเดียว ซึ่งถูกที่สุด หมายถึง prompt ที่ลงท้ายด้วยเครื่องหมายคำถาม ขึ้นต้นด้วยคำถาม (explain, what, how is, can, should, ...) โดยไม่มีคำกริยาที่ขอให้เปลี่ยน หรือมีคำถามภาษาไทย (อธิบาย, ทำไม, อย่างไร, ไหม, ...) โดยไม่มีคำที่ขอให้เปลี่ยนแปลง (เพิ่ม, แก้, สร้าง, ...) คำขอสุภาพให้เปลี่ยนบางอย่าง ("can you add...", "please fix...") นับเป็นการเปลี่ยนแปลง
- งานแก้ไขที่ไม่ใช่งานภาพเลือก `developer` เสมอ บวก: `tester` เมื่อมี test, bug, fix, regression, feature, implement; `reviewer` เมื่อมี refactor, migrate, implement, feature หรือ prompt ยาว; `security` เมื่อมี auth, login, token, password, secret, crypto, sql, upload, permission, payment; `architecture` เมื่อมี architecture, "design the", module, boundary, "api design", migrate; `designer` เมื่อมี ui, ux, screen, layout, mockup, wireframe, diagram, logo จับคู่ทั้งคำ ไม่สนตัวพิมพ์ และรับคำลงท้ายทั่วไป (tests, fixing, migrated, boundaries) คำที่ขึ้นต้นหรือลงท้ายด้วยสัญลักษณ์ (`.env`, `c++`) จับคู่ได้ และคำอังกฤษที่ติดกับข้อความไทยก็นับ เมื่อคำถามไม่เลือก role ใดเลย flag ที่ใช้กับ role เท่านั้น (`--require-codex`, `--keep-going`, `--sequential`) จะถูกละเว้นและเหตุผลของการเลือกจะบอกไว้ เพิ่มคำของคุณเองใน `auto.keywords` role ที่คุณสร้างเองก็ใส่คำได้ที่นั่นและจะถูกเลือกเป็นลำดับสุดท้าย
- รันไม่เกิน `auto.maxRoles` role (ค่าเริ่มต้น 3) ถ้าตรงมากกว่านั้นจะเก็บตามลำดับ `developer`, `security`, `tester`, `reviewer`, `architecture`, `designer` และแสดงตัวที่ถูกตัด role ที่เลือกรันตามลำดับมาตรฐาน
- `--auto` ใช้ร่วมกับ `--role`, `--roles` หรือ `--team` ไม่ได้ (error) เมื่อ `auto.enabled: true` การระบุ `--role`, `--roles` หรือ `--team` เองจะชนะในรันนั้น และ `--no-auto` ปิด auto ในรันนั้น

```bash
orch explain "implement login with a password reset token"   # เลือก role อะไร เพราะอะไร ไม่เรียก model
orch run --auto --dry-run "implement login with a password reset token"
orch run --auto "fix the typo in README"
```

การรันแบบ auto จริงพิมพ์การเลือก (`auto: roles developer, tester`) และเหตุผลที่ stderr หลังคำตอบ ผ่าน MCP ท้ายผลลัพธ์จะมี `auto=` และ `dropped=` เมื่อมี role ที่ถูกตัดเพราะขีดจำกัด

## วางแผนก่อนด้วย `--dry-run`

`--dry-run` แสดงว่า role ไหนจะรันบนเอเจนต์ไหน และเรียก model กี่ครั้ง รวมถึง role ที่จะถูกข้าม โดยไม่เสียโทเค่น

```text
plan: 3 model calls planned
  developer  claude
  tester     claude
  reviewer   claude
```

## ต้นทุน

หลาย role คือหลายการเรียก และทุกการเรียกโหลด context คงที่ของเอเจนต์ก่อน (ดู [ผลวัดจริง](/th/guide/benchmarks)) ทีม `standard` จึงแพงราวสามเท่าของการเรียกครั้งเดียว ประโยชน์คือการตรวจและ test ไม่ใช่การประหยัด เพื่อคุมต้นทุน: ใช้เฉพาะ role ที่จำเป็น ให้ role อ่านอย่างเดียวใช้ [context preset](/th/guide/configuration#context-presets) เช่น `lean` (`reviewer` ในตัวใช้อยู่แล้ว) และเทียบด้วย `orch usage --by role`

## สิทธิ์

`developer` และ `tester` ถูกสร้างมาให้แก้โปรเจกต์ของคุณ เอเจนต์แบบ headless แก้ไฟล์ไม่ได้ถ้าไม่มี flag สิทธิ์ role เหล่านี้จึงพกมาผ่าน `agentArgs` (Claude `--permission-mode acceptEdits`, Codex `-s workspace-write`) การใช้ role เหล่านี้ทำให้เอเจนต์แก้ไฟล์ในโฟลเดอร์ที่คุณรันได้ ควรตรวจผลด้วย `git diff`

## การปรับแต่ง

role และทีมคือ config ธรรมดา ดู [Roles และทีม](/th/guide/configuration#roles-และทีม) สำหรับทุกคีย์ และ [defaults reference](/reference/config) สำหรับค่าในตัว
