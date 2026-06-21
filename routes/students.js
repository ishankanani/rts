const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../lib/firebase');
const { auth, requireRole } = require('../middleware/auth');

const router = express.Router();
const encodeEmail = (e) => e.replace(/\./g, '__').replace(/@/g, '--');

router.get('/', auth, requireRole('admin', 'professor'), async (req, res) => {
  try {
    const snap = await db.ref('students').get();
    if (!snap.exists()) return res.json([]);
    const students = [];
    snap.forEach(c => students.push({ id: c.key, ...c.val() }));
    res.json(students);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', auth, requireRole('admin'), async (req, res) => {
  try {
    const { name, email, studentNumber, nfcCardId, password } = req.body;
    if (!name || !email || !studentNumber)
      return res.status(400).json({ error: 'name, email, studentNumber are required' });

    const exists = await db.ref(`emailIndex/${encodeEmail(email)}`).get();
    if (exists.exists()) return res.status(400).json({ error: 'Email already exists' });

    const passwordHash = await bcrypt.hash(password || studentNumber, 10);
    const uid = nfcCardId ? nfcCardId.toUpperCase().trim() : null;

    const userRef = db.ref('users').push();
    await userRef.set({ name, email, role: 'student', passwordHash, createdAt: new Date().toISOString() });

    const studentRef = db.ref('students').push();
    await studentRef.set({ userId: userRef.key, name, email, studentNumber, nfcCardId: uid, subjectIds: {}, createdAt: new Date().toISOString() });

    await db.ref(`emailIndex/${encodeEmail(email)}`).set(userRef.key);
    await db.ref(`userProfileIndex/${userRef.key}`).set(studentRef.key);
    if (uid) await db.ref(`nfcIndex/${uid}`).set(studentRef.key);

    res.status(201).json({ success: true, studentId: studentRef.key, userId: userRef.key });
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
    const { name, email, studentNumber, nfcCardId } = req.body;
    const updates = {};
    if (name) updates.name = name;
    if (email) updates.email = email;
    if (studentNumber) updates.studentNumber = studentNumber;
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
