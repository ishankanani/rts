const express = require('express');
const { db } = require('../lib/firebase');
const { auth } = require('../middleware/auth');

const router = express.Router();

// NFC scan from Pico W (no JWT — uses device token)
router.post('/scan', async (req, res) => {
  try {
    const { deviceToken, cardUid } = req.body;
    if (!deviceToken || deviceToken !== process.env.DEVICE_TOKEN)
      return res.status(401).json({ success: false, message: 'Invalid device token' });
    if (!cardUid)
      return res.status(400).json({ success: false, message: 'cardUid is required' });

    const uid = cardUid.toUpperCase().trim();

    const studentIdSnap = await db.ref(`nfcIndex/${uid}`).get();
    if (!studentIdSnap.exists())
      return res.status(404).json({ success: false, message: 'Card not registered to any student' });

    const studentId = studentIdSnap.val();
    const studentSnap = await db.ref(`students/${studentId}`).get();
    if (!studentSnap.exists())
      return res.status(404).json({ success: false, message: 'Student not found' });

    const student = studentSnap.val();
    const subjectIds = Object.keys(student.subjectIds || {});
    if (subjectIds.length === 0)
      return res.status(404).json({ success: false, message: 'Not enrolled in any subject' });

    let sessionId = null;
    for (const subjectId of subjectIds) {
      const activeSnap = await db.ref(`activeSessions/${subjectId}`).get();
      if (activeSnap.exists()) { sessionId = activeSnap.val(); break; }
    }
    if (!sessionId)
      return res.status(404).json({ success: false, message: 'No active class session for your subjects' });

    const sessionSnap = await db.ref(`sessions/${sessionId}`).get();
    const session = sessionSnap.val();

    const existingSnap = await db.ref(`attendance/${sessionId}/${studentId}`).get();
    if (existingSnap.exists()) {
      return res.json({
        success: false, already: true,
        message: `Already marked for ${session.subjectName}`,
        student: { name: student.name, rollNumber: student.rollNumber }
      });
    }

    const now = new Date().toISOString();
    await db.ref(`attendance/${sessionId}/${studentId}`).set({
      studentName: student.name, rollNumber: student.rollNumber,
      nfcCardId: uid, scannedAt: now,
      subjectId: session.subjectId, subjectName: session.subjectName,
      sessionDate: session.date
    });

    await db.ref(`studentAttendance/${studentId}/${sessionId}`).set({
      subjectId: session.subjectId, subjectName: session.subjectName,
      scannedAt: now, sessionDate: session.date
    });

    const countSnap = await db.ref(`sessions/${sessionId}/attendanceCount`).get();
    await db.ref(`sessions/${sessionId}/attendanceCount`).set((countSnap.val() || 0) + 1);

    res.json({
      success: true,
      message: `Present: ${student.name}`,
      student: { name: student.name, rollNumber: student.rollNumber },
      subject: session.subjectName,
      session: { id: sessionId }
    });
  } catch (err) {
    console.error('Scan error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Generic GET /api/attendance with optional query params: sessionId, studentId, subjectId
router.get('/', auth, async (req, res) => {
  try {
    const { sessionId, studentId, subjectId } = req.query;

    // By session
    if (sessionId) {
      const snap = await db.ref(`attendance/${sessionId}`).get();
      if (!snap.exists()) return res.json({ records: [] });
      const records = [];
      snap.forEach(c => records.push({ studentId: c.key, sessionId, ...c.val() }));
      records.sort((a, b) => new Date(a.scannedAt) - new Date(b.scannedAt));
      return res.json({ records });
    }

    // By student
    if (studentId) {
      if (req.user.role === 'student' && req.user.profileId !== studentId)
        return res.status(403).json({ error: 'Forbidden' });
      const snap = await db.ref(`studentAttendance/${studentId}`).get();
      if (!snap.exists()) return res.json({ records: [] });
      const records = [];
      snap.forEach(c => {
        const v = c.val();
        if (!subjectId || v.subjectId === subjectId)
          records.push({ sessionId: c.key, studentId, ...v });
      });
      records.sort((a, b) => new Date(b.scannedAt) - new Date(a.scannedAt));
      return res.json({ records });
    }

    // By subject (admin/professor)
    if (subjectId) {
      const sessionsSnap = await db.ref(`subjectSessions/${subjectId}`).get();
      if (!sessionsSnap.exists()) return res.json({ records: [] });
      const records = [];
      const fetches = [];
      sessionsSnap.forEach(c => {
        fetches.push(db.ref(`attendance/${c.key}`).get().then(snap => {
          if (snap.exists()) snap.forEach(r => records.push({ sessionId: c.key, studentId: r.key, ...r.val() }));
        }));
      });
      await Promise.all(fetches);
      records.sort((a, b) => new Date(b.scannedAt) - new Date(a.scannedAt));
      return res.json({ records });
    }

    // Admin: all attendance (across all sessions) — limited for performance
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    const sessSnap = await db.ref('sessions').get();
    if (!sessSnap.exists()) return res.json({ records: [] });
    const records = [];
    const fetches = [];
    sessSnap.forEach(c => {
      fetches.push(db.ref(`attendance/${c.key}`).get().then(snap => {
        if (snap.exists()) snap.forEach(r => records.push({ sessionId: c.key, studentId: r.key, ...r.val() }));
      }));
    });
    await Promise.all(fetches);
    records.sort((a, b) => new Date(b.scannedAt) - new Date(a.scannedAt));
    res.json({ records: records.slice(0, 200) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
