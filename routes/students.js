const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../lib/firebase');
const { auth, requireRole } = require('../middleware/auth');

const router = express.Router();
const encodeEmail = (e) => e.replace(/\./g, '__').replace(/@/g, '--');

router.get('/', auth, requireRole('admin', 'professor'), async (req, res) => {
  try {
    const snap = await db.ref('students').get();
    if (!snap.exists()) return res.json({ students: [] });
    const students = [];
    snap.forEach(c => students.push({ id: c.key, ...c.val() }));
    res.json({ students });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', auth, requireRole('admin'), async (req, res) => {
  try {
    const { name, email, password, rollNumber, nfcCardId } = req.body;
    if (!name || !email || !rollNumber)
      return res.status(400).json({ error: 'name, email, rollNumber are required' });

    const exists = await db.ref(`emailIndex/${encodeEmail(email)}`).get();
    if (exists.exists()) return res.status(400).json({ error: 'Email already exists' });

    const passwordHash = await bcrypt.hash(password || rollNumber, 10);
    const uid = nfcCardId ? nfcCardId.toUpperCase().trim() : null;

    const userRef = db.ref('users').push();
    await userRef.set({ name, email, role: 'student', passwordHash, createdAt: new Date().toISOString() });

    const studentRef = db.ref('students').push();
    await studentRef.set({ userId: userRef.key, name, email, rollNumber, nfcCardId: uid, subjectIds: {}, createdAt: new Date().toISOString() });

    await db.ref(`emailIndex/${encodeEmail(email)}`).set(userRef.key);
    await db.ref(`userProfileIndex/${userRef.key}`).set(studentRef.key);
    if (uid) await db.ref(`nfcIndex/${uid}`).set(studentRef.key);

    res.status(201).json({ student: { id: studentRef.key, name, email, rollNumber, nfcCardId: uid } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Attendance summary per subject for a student
router.get('/:id/attendance', auth, async (req, res) => {
  try {
    const studentId = req.params.id;
    if (req.user.role === 'student' && req.user.profileId !== studentId)
      return res.status(403).json({ error: 'Forbidden' });

    const [studentSnap, attendSnap] = await Promise.all([
      db.ref(`students/${studentId}`).get(),
      db.ref(`studentAttendance/${studentId}`).get()
    ]);
    if (!studentSnap.exists()) return res.status(404).json({ error: 'Student not found' });

    const subjectIds = Object.keys(studentSnap.val().subjectIds || {});
    if (!subjectIds.length) return res.json({ subjects: [] });

    // Count attended sessions per subject
    const attendedBySubject = {};
    if (attendSnap.exists()) {
      attendSnap.forEach(c => {
        const subId = c.val().subjectId;
        if (subId) attendedBySubject[subId] = (attendedBySubject[subId] || 0) + 1;
      });
    }

    // Fetch each subject and total session count
    const subjects = await Promise.all(subjectIds.map(async subId => {
      const [subSnap, sessSnap] = await Promise.all([
        db.ref(`subjects/${subId}`).get(),
        db.ref(`subjectSessions/${subId}`).get()
      ]);
      const sub = subSnap.exists() ? subSnap.val() : {};
      const total = sessSnap.exists() ? Object.keys(sessSnap.val()).length : 0;
      const attended = attendedBySubject[subId] || 0;
      return { id: subId, name: sub.name, code: sub.code, attended, total, percentage: total > 0 ? Math.round((attended / total) * 100) : 0 };
    }));

    res.json({ subjects });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', auth, requireRole('admin', 'professor'), async (req, res) => {
  try {
    const snap = await db.ref(`students/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    res.json({ id: snap.key, ...snap.val() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', auth, requireRole('admin'), async (req, res) => {
  try {
    const snap = await db.ref(`students/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    const student = snap.val();
    const { name, email, rollNumber, nfcCardId } = req.body;
    const updates = {};
    if (name) updates.name = name;
    if (email) updates.email = email;
    if (rollNumber) updates.rollNumber = rollNumber;
    if (nfcCardId !== undefined) {
      const newUid = nfcCardId ? nfcCardId.toUpperCase().trim() : null;
      updates.nfcCardId = newUid;
      if (student.nfcCardId) await db.ref(`nfcIndex/${student.nfcCardId}`).remove();
      if (newUid) await db.ref(`nfcIndex/${newUid}`).set(req.params.id);
    }
    await db.ref(`students/${req.params.id}`).update(updates);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', auth, requireRole('admin'), async (req, res) => {
  try {
    const snap = await db.ref(`students/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    const s = snap.val();
    await db.ref(`users/${s.userId}`).remove();
    await db.ref(`emailIndex/${encodeEmail(s.email)}`).remove();
    await db.ref(`userProfileIndex/${s.userId}`).remove();
    if (s.nfcCardId) await db.ref(`nfcIndex/${s.nfcCardId}`).remove();
    await db.ref(`students/${req.params.id}`).remove();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
