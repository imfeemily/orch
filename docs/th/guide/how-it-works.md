# การทำงานเบื้องหลัง

orch อยู่ระหว่างเครื่องมือของคุณกับเอเจนต์เขียนโค้ดสองตัว ทุกอย่างรันบนเครื่องคุณ โดยใช้สิทธิ์ Claude Code และ Codex ที่คุณมีอยู่แล้ว

## สถาปัตยกรรม

![CLI และ orch-mcp เชื่อมกับ daemon ผ่าน Unix socket เพื่อจัดคิวงาน เลือกเอเจนต์ และเรียก Claude Code หรือ Codex](/img/architecture.svg)

ใน Terminal คุณเรียก `orch` ได้โดยตรง ส่วนแอปที่รองรับ MCP เช่น Claude Code, Codex และโปรแกรมแก้ไขโค้ด จะคุยกับ `orch-mcp` ผ่าน stdio ทั้งสองทางเชื่อมกับ daemon ตัวเดียวกันผ่าน Unix socket เส้นประแสดงว่า `orch ui` อ่านสถานะงานได้โดยไม่ส่งงานเข้าคิว

daemon จัดคิวงานแยกตาม Git checkout แต่ละครั้งที่เรียกเอเจนต์ router จะเลือกผู้ให้บริการ แล้ว adapter เรียก CLI ของผู้ให้บริการนั้น ระบบเก็บ cooldown และงานล่าสุดใน `state.json` บันทึกการใช้โทเคนใน `usage.jsonl` และเก็บงานเบื้องหลังกับประวัติ session ใน `orch.db`

## Failover

![งานถูกจัด tier เลือกเอเจนต์ และรัน เมื่อติด rate limit หรือล้มเหลว orch บันทึก cooldown เขียน handoff แล้วทำต่อที่เอเจนต์อีกตัว](/img/failover.svg)

เมื่อเอเจนต์ติด rate limit หรือล้มเหลว orch บันทึก cooldown (ตามเวลา reset ที่เอเจนต์แจ้ง) สร้าง handoff จาก prompt เดิม `git diff` ของคุณ และสรุปสั้นๆ แล้วทำงานให้จบที่เอเจนต์อีกตัว ถ้าใช้ `--only` จะไม่ failover แต่แจ้งให้ทราบ

## Role และทีม

![Developer ตามด้วย tester แล้ว reviewer กับ security ทำงานขนานกัน เก็บเป็น artifact ส่วน role designer ใช้ Codex สร้างภาพ](/img/roles.svg)

ทีมรัน role ตามลำดับและส่ง handoff สั้นๆ จาก role หนึ่งไปอีก role role แบบอ่านอย่างเดียวที่อยู่ติดกัน (reviewer, security) รันขนานกัน ประหยัดเวลาแต่ไม่ประหยัดโทเค่น role designer ต้องใช้ Codex เพราะมีแต่ Codex ที่สร้างภาพได้ ดู [Roles](/th/guide/roles)
