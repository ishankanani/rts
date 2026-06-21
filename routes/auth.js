const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { db } = require('../lib/firebase');
const { auth } = require('../middleware/auth');

const router = express.Router();

// RTDB keys cannot contain . @ so encode email for use as a key
const encodeEmail = (e) => e.replace(/\./g, '__').replace(/@/g, '--');

// One-time admin setup
router.post('/setup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
      return res.status(400).json({ error: 'name, email, and password are required' });

    const adminSnap = await db.ref('adminExists').get();
    if (adminSnap.exists()) return res.status(400).json({ error: 'Admin already exists' });

    const passwordHash = await bcrypt.hash(password, 10);
    const userRef = db.ref('users').push();
    await userRef.set({ name, email, role: 'admin', passwordHash, createdAt: new Date().toISOString() });
    await db.ref(`emailIndex/${encodeEmail(email)}`).set(userRef.key);
    await db.ref('adminExists').set(true);

    res.status(201).json({ success: true, message: 'Admin created', userId: userRef.key });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Login for all roles
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'email and password are required' });

    const userIdSnap = await db.ref(`emailIndex/${encodeEmail(email)}`).get();
    if (!userIdSnap.exists()) return res.status(401).json({ error: 'Invalid credentials' });

    const userId = userIdSnap.val();
    const userSnap = await db.ref(`users/${userId}`).get();
    if (!userSnap.exists()) return res.status(401).json({ error: 'Invalid credentials' });

    const user = userSnap.val();
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    // Resolve profile document ID (for students and professors)
    let profileId = userId;
    const profileSnap = await db.ref(`userProfileIndex/${userId}`).get();
    if (profileSnap.exists()) profileId = profileSnap.val();

    const token = jwt.sign(
      { userId, role: user.role, name: user.name, email: user.email, profileId },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({ token, user: { id: userId, name: user.name, email: user.email, role: user.role, profileId } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/me', auth, (req, res) => res.json({ user: req.user }));

module.exports = router;
