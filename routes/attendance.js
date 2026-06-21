const express = require('express');
const { db } = require('../lib/firebase');
const { auth } = require('../middleware/auth');

const router = express.Router();

// NFC scan from Pico W
router.post('/scan', async (req, res) => {
  try {
    const { deviceToken, cardUid } = req.body;
    if (!deviceToken || deviceToken !== process.env.DEVICE_TOKEN)
      return res.status(401).json({ success: false, message: 'Invalid device token' });
    if (!cardUid)
      return res.status(400).json({ success: false, message: 'cardUid is required' });

    const uid = cardUid.toUpperCase().trim();

    // 1. Find student by NFC card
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

    // 2. Find active session for any of student's subjects
    let sessionId = null;
    for (const subjectId of subjectIds) {
      const activeSnap = await db.ref(`activeSessions/${subjectId}`).get();
      if (activeSnap.exists()) { sessionId = activeSnap.val(); break; }
    }
    if (!sessionId)
      return res.status(404).json({ success: false, message: 'No active class session for your subjects' });

    const sessionSnap = await db.ref(`sessions/${sessionId}`).get();
    const session = sessionSnap.val();

    // 3. Check if already marked (direct path lookup — no index needed)
    const existingSnap = await db.ref(`attendance/${sessionId}/${studentId}`).get();
    if (existingSnap.exists()) {
      return res.json({
        success: false, already: true,
        message: `Already marked for ${session.subjectName}`,
        student: { name: student.name, studentNumber: student.studentNumber }
      });
    }

    // 4. Mark attendance
    const now = new Date().toISOString();
    await db.ref(`attendance/${sessionId}/${studentId}`).set({
      studentName: student.name, studentNumber: student.studentNumber,
      nfcCardId: uid, timestamp: now,
      subjectId: session.subjectId, subjectName: session.subjectName
    });

    // 5. Update student's attendance index (for history queries)
    await db.ref(`studentAttendance/${studentId}/${sessionId}`).set({
      subjectId: session.subjectId, subjectName: session.subjectName, timestamp: now
    });

    // 6. Increment session count
    const countSnap = await db.ref(`sessions/${sessionId}/attendanceCount`).get();
    await db.ref(`sessions/${sessionId}/attendanceCount`).set((countSnap.val() || 0) + 1);

    res.json({
      success: true,
      message: `Present: ${student.name}`,
      student: { name: student.name, studentNumber: student.studentNumber },
      subject: session.subjectName,
      session: { id: sessionId }
    });
  } catch (err) {
    console.error('Scan error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Get attendance for a session
router.get('/session/:sessionId', auth, async (req, res) => {
  try {
    const snap = await db.ref(`attendance/${req.params.sessionId}`).get();
    if (!snap.exists()) return res.json([]);
    const records = [];
    snap.forEach(c => records.push({ studentId: c.key, ...c.val() }));
    records.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
    res.json(records);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Get all attendance for a subject
router.get('/subject/:subjectId', auth, async (req, res) => {
  try {
    const sessionsSnap = await db.ref(`subjectSessions/${req.params.subjectId}`).get();
    if (!sessionsSnap.exists()) return res.json([]);

    const records = [];
    const fetches = [];
    sessionsSnap.forEach(c => {
      fetches.push(db.ref(`attendance/${c.key}`).get().then(snap => {
        if (snap.exists()) snap.forEach(r => records.push({ sessionId: c.key, studentId: r.key, ...r.val() }));
      }));
    });
    await Promise.all(fetches);
    records.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    res.json(records);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Get attendance history for a student
router.get('/student/:studentId', auth, async (req, res) => {
  try {
    if (req.user.role === 'student' && req.user.profileId !== req.params.studentId)
      return res.status(403).json({ error: 'Forbidden' });

    const snap = await db.ref(`studentAttendance/${req.params.studentId}`).get();
    if (!snap.exists()) return res.json([]);
    const records = [];
    snap.forEach(c => records.push({ sessionId: c.key, ...c.val() }));
    records.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    res.json(records);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Attendance percentage for a student in a subject
router.get('/stats/:studentId/:subjectId', auth, async (req, res) => {
  try {
    const { studentId, subjectId } = req.params;
    const sessionsSnap = await db.ref(`subjectSessions/${subjectId}`).get();
    const totalSessions = sessionsSnap.exists() ? Object.keys(sessionsSnap.val()).length : 0;

    const attendSnap = await db.ref(`studentAttendance/${studentId}`).get();
    let attended = 0;
    if (attendSnap.exists()) {
      attendSnap.forEach(c => { if (c.val().subjectId === subjectId) attended++; });
    }
    const percentage = totalSessions > 0 ? Math.round((attended / totalSessions) * 100) : 0;
    res.json({ attended, totalSessions, percentage });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
