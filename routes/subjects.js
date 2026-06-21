const express = require('express');
const { db } = require('../lib/firebase');
const { auth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', auth, async (req, res) => {
  try {
    const snap = await db.ref('subjects').get();
    if (!snap.exists()) return res.json({ subjects: [] });
    const all = [];
    snap.forEach(c => all.push({ id: c.key, ...c.val() }));

    if (req.user.role === 'admin') return res.json({ subjects: all });
    if (req.user.role === 'professor') return res.json({ subjects: all.filter(s => s.professorId === req.user.profileId) });
    if (req.user.role === 'student') {
      const studentSnap = await db.ref(`students/${req.user.profileId}`).get();
      const ids = Object.keys(studentSnap.exists() ? (studentSnap.val().subjectIds || {}) : {});
      return res.json({ subjects: all.filter(s => ids.includes(s.id)) });
    }
    res.json({ subjects: [] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', auth, requireRole('admin'), async (req, res) => {
  try {
    const { name, code, professorId } = req.body;
    if (!name || !code) return res.status(400).json({ error: 'name and code are required' });

    const subjectRef = db.ref('subjects').push();
    await subjectRef.set({ name, code, professorId: professorId || null, studentIds: {}, createdAt: new Date().toISOString() });

    if (professorId) {
      await db.ref(`professors/${professorId}/subjectIds/${subjectRef.key}`).set(true);
    }
    res.status(201).json({ subject: { id: subjectRef.key, name, code, professorId: professorId || null } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', auth, async (req, res) => {
  try {
    const snap = await db.ref(`subjects/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    res.json({ id: snap.key, ...snap.val() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Assign professor to subject
router.put('/:id/professor', auth, requireRole('admin'), async (req, res) => {
  try {
    const { professorId } = req.body;
    const subjectId = req.params.id;
    const snap = await db.ref(`subjects/${subjectId}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Subject not found' });
    const prev = snap.val().professorId;
    if (prev) await db.ref(`professors/${prev}/subjectIds/${subjectId}`).remove();
    await db.ref(`subjects/${subjectId}/professorId`).set(professorId);
    await db.ref(`professors/${professorId}/subjectIds/${subjectId}`).set(true);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Enroll student in subject
router.post('/:id/students', auth, requireRole('admin'), async (req, res) => {
  try {
    const { studentId } = req.body;
    if (!studentId) return res.status(400).json({ error: 'studentId is required' });
    const subjectId = req.params.id;

    const [subSnap, studSnap] = await Promise.all([
      db.ref(`subjects/${subjectId}`).get(),
      db.ref(`students/${studentId}`).get()
    ]);
    if (!subSnap.exists()) return res.status(404).json({ error: 'Subject not found' });
    if (!studSnap.exists()) return res.status(404).json({ error: 'Student not found' });

    await db.ref(`subjects/${subjectId}/studentIds/${studentId}`).set(true);
    await db.ref(`students/${studentId}/subjectIds/${subjectId}`).set(true);
    res.json({ success: true, message: `${studSnap.val().name} enrolled in ${subSnap.val().name}` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Remove student from subject
router.delete('/:id/students/:studentId', auth, requireRole('admin'), async (req, res) => {
  try {
    const { id: subjectId, studentId } = req.params;
    await db.ref(`subjects/${subjectId}/studentIds/${studentId}`).remove();
    await db.ref(`students/${studentId}/subjectIds/${subjectId}`).remove();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
