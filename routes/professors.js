const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../lib/firebase');
const { auth, requireRole } = require('../middleware/auth');

const router = express.Router();
const encodeEmail = (e) => e.replace(/\./g, '__').replace(/@/g, '--');

router.get('/', auth, requireRole('admin'), async (req, res) => {
  try {
    const snap = await db.ref('professors').get();
    if (!snap.exists()) return res.json({ professors: [] });
    const professors = [];
    snap.forEach(c => professors.push({ id: c.key, ...c.val() }));
    res.json({ professors });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', auth, requireRole('admin'), async (req, res) => {
  try {
    const { name, email, password, department } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'name, email, password are required' });

    const exists = await db.ref(`emailIndex/${encodeEmail(email)}`).get();
    if (exists.exists()) return res.status(400).json({ error: 'Email already exists' });

    const passwordHash = await bcrypt.hash(password, 10);

    const userRef = db.ref('users').push();
    await userRef.set({ name, email, role: 'professor', passwordHash, createdAt: new Date().toISOString() });

    const profRef = db.ref('professors').push();
    await profRef.set({ userId: userRef.key, name, email, department: department || '', subjectIds: {}, createdAt: new Date().toISOString() });

    await db.ref(`emailIndex/${encodeEmail(email)}`).set(userRef.key);
    await db.ref(`userProfileIndex/${userRef.key}`).set(profRef.key);

    res.status(201).json({ professor: { id: profRef.key, name, email, department: department || '' } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', auth, requireRole('admin'), async (req, res) => {
  try {
    const snap = await db.ref(`professors/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    res.json({ id: snap.key, ...snap.val() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', auth, requireRole('admin'), async (req, res) => {
  try {
    const snap = await db.ref(`professors/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    const p = snap.val();
    await db.ref(`users/${p.userId}`).remove();
    await db.ref(`emailIndex/${encodeEmail(p.email)}`).remove();
    await db.ref(`userProfileIndex/${p.userId}`).remove();
    await db.ref(`professors/${req.params.id}`).remove();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
