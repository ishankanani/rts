const express = require('express');
const { db } = require('../lib/firebase');
const { auth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Start a session (professor only)
router.post('/', auth, requireRole('professor'), async (req, res) => {
  try {
    const { subjectId } = req.body;
    if (!subjectId) return res.status(400).json({ error: 'subjectId is required' });

    const subjectSnap = await db.ref(`subjects/${subjectId}`).get();
    if (!subjectSnap.exists()) return res.status(404).json({ error: 'Subject not found' });
    if (subjectSnap.val().professorId !== req.user.profileId)
      return res.status(403).json({ error: 'This subject is not assigned to you' });

    const activeSnap = await db.ref(`activeSessions/${subjectId}`).get();
    if (activeSnap.exists())
      return res.status(400).json({ error: 'A session is already active for this subject', sessionId: activeSnap.val() });

    const subject = subjectSnap.val();
    const now = new Date();
    const sessionRef = db.ref('sessions').push();

    await sessionRef.set({
      subjectId, subjectName: subject.name, subjectCode: subject.code,
      professorId: req.user.profileId, professorName: req.user.name,
      date: now.toISOString().split('T')[0],
      startTime: now.toISOString(), endTime: null,
      status: 'active', attendanceCount: 0,
      createdAt: now.toISOString()
    });

    await db.ref(`activeSessions/${subjectId}`).set(sessionRef.key);
    await db.ref(`subjectSessions/${subjectId}/${sessionRef.key}`).set(true);

    res.status(201).json({ session: { id: sessionRef.key, subjectId, subjectName: subject.name, startTime: now.toISOString(), status: 'active' } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Get all active sessions
router.get('/active', auth, async (req, res) => {
  try {
    const activeSnap = await db.ref('activeSessions').get();
    if (!activeSnap.exists()) return res.json({ sessions: [] });

    const sessions = [];
    const fetches = [];
    activeSnap.forEach(c => {
      fetches.push(db.ref(`sessions/${c.val()}`).get().then(s => {
        if (s.exists()) sessions.push({ id: s.key, ...s.val() });
      }));
    });
    await Promise.all(fetches);
    res.json({ sessions });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// List sessions (admin sees all, professor sees own)
router.get('/', auth, requireRole('admin', 'professor'), async (req, res) => {
  try {
    const snap = await db.ref('sessions').get();
    if (!snap.exists()) return res.json({ sessions: [] });
    const sessions = [];
    snap.forEach(c => sessions.push({ id: c.key, ...c.val() }));
    const filtered = req.user.role === 'admin'
      ? sessions
      : sessions.filter(s => s.professorId === req.user.profileId);
    filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    res.json({ sessions: filtered });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Get single session
router.get('/:id', auth, async (req, res) => {
  try {
    const snap = await db.ref(`sessions/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    res.json({ id: snap.key, ...snap.val() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// End a session (professor only)
router.put('/:id/end', auth, requireRole('professor'), async (req, res) => {
  try {
    const snap = await db.ref(`sessions/${req.params.id}`).get();
    if (!snap.exists()) return res.status(404).json({ error: 'Not found' });
    const session = snap.val();
    if (session.professorId !== req.user.profileId) return res.status(403).json({ error: 'Not your session' });
    if (session.status !== 'active') return res.status(400).json({ error: 'Session is not active' });

    await db.ref(`sessions/${req.params.id}`).update({ status: 'ended', endTime: new Date().toISOString() });
    await db.ref(`activeSessions/${session.subjectId}`).remove();
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
