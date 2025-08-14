const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const dotenv = require('dotenv');
const cors = require('cors');
const User = require('./models/user');
const jwt = require('jsonwebtoken');
const auth = require('./middleware/auth');
const Item = require('./models/items');
const isAdmin = require('./middleware/isAdmin');
const upload = require('./middleware/upload');


dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));

// Connect to MongoDB
mongoose.connect(process.env.MONGODB_URI, {
  useNewUrlParser: true,
  useUnifiedTopology: true,
})
.then(() => console.log('✅ MongoDB connected'))
.catch((err) => console.error('❌ MongoDB connection error:', err.message));

// Root endpoint for browser testing
app.get('/', (req, res) => {
  res.send('Welcome to Zetech Lost and Found Backend!');
});

// Register route
app.post('/api/register', async (req, res) => {
  if (!req.body) {
    return res.status(400).json({ message: 'Request body is missing' });
  }
  const { email, password } = req.body;

  // Basic validation
  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  if (!email.endsWith('@zetech.ac.ke')) {
    return res.status(400).json({ message: 'Use a Zetech University email address' });
  }

  try {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = new User({ email, password: hashedPassword });

    await newUser.save();

    res.status(201).json({ message: 'User registered successfully' });
  } catch (err) {
    console.error('❌ Error registering user:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});




//login user
// POST /api/login
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;

  // Basic checks
  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required' });
  }

  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid credentials' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials' });

    // Generate JWT
    const token = jwt.sign(
      { userId: user._id, email: user.email,role:user.role },
      process.env.JWT_SECRET || 'secretkey',
      { expiresIn: '1d' }
    );

    res.json({ message: 'Login successful', token });
  } catch (err) {
    console.error('❌ Login error:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});

//adding items
app.post('/api/items', auth, upload.single('photo'), async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      location,
      dateLostFound,
      status,
    } = req.body;

    const newItem = new Item({
      title,
      description,
      category,
      location,
      dateLostFound: new Date(dateLostFound),
      status,
      photoUrl: req.file ? `uploads/${req.file.filename}` : null,
      reportedBy: req.user.userId,
    });

    // 👀 Try to find a matching item
    const oppositeStatus = status === 'lost' ? 'found' : 'lost';
    const match = await Item.findOne({
      category,
      location,
      status: oppositeStatus,
      isClaimed: { $ne: true },
      isVerified: true,
      dateLostFound: {
        $gte: new Date(new Date(dateLostFound).getTime() - 1000 * 60 * 60 * 24 * 2), // 2 days before
        $lte: new Date(new Date(dateLostFound).getTime() + 1000 * 60 * 60 * 24 * 2), // 2 days after
      },
    });

    await newItem.save();

    res.status(201).json({
      message: match
        ? 'Item posted. 🔔 A potential match was found!'
        : 'Item posted successfully.',
      item: newItem,
      matchedItem: match || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to create item' });
  }
});

//searching item
app.get('/api/items', async (req, res) => {
  const { category, status, startDate, endDate, location } = req.query;

  const filter = {};
  if (category) filter.category = category;
  if (status) filter.status = status;
  if (location) filter.location = location;
  if (startDate || endDate) {
    filter.dateLostFound = {};
    if (startDate) filter.dateLostFound.$gte = new Date(startDate);
    if (endDate) filter.dateLostFound.$lte = new Date(endDate);
  }

  try {
    const items = await Item.find(filter).sort({ dateLostFound: -1 });
    res.json(items);
  } catch (err) {
    console.error('Error fetching items:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});
//item claimed
app.post('/api/items/:id/claim', auth, async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    if (item.isClaimed) return res.status(400).json({ message: 'Item already claimed' });

    item.isClaimed = true;
    await item.save();

    res.json({ message: 'Item marked as claimed', item });
  } catch (err) {
    console.error('Error claiming item:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// ADMIN VERIFICATION
app.post('/api/items/:id/verify', auth, isAdmin, async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    item.isVerified = true;
    await item.save();

    res.json({ message: 'Item verified by admin', item });
  } catch (err) {
    console.error('Error verifying item:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// Admin view all items
app.get('/api/admin/items', auth, isAdmin, async (req, res) => {
  try {
    const items = await Item.find()
      .populate('reportedBy', 'email role') // show user email & role
      .sort({ createdAt: -1 });

    res.json(items);
  } catch (err) {
    console.error('Error fetching all items:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});
app.get('/api/admin/reporting-users', auth, isAdmin, async (req, res) => {
  try {
    // Group items by user and count how many each reported
    const reports = await Item.aggregate([
      {
        $group: {
          _id: '$reportedBy',
          totalReported: { $sum: 1 }
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      {
        $unwind: '$user'
      },
      {
        $project: {
          email: '$user.email',
          role: '$user.role',
          totalReported: 1
        }
      },
      {
        $sort: { totalReported: -1 } // Optional: sort by report count
      }
    ]);

    res.json(reports);
  } catch (err) {
    console.error('Error fetching reporting users:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});

app.get('/api/admin/reporting-stats', auth, isAdmin, async (req, res) => {
  try {
    const stats = await Item.aggregate([
      {
        $group: {
          _id: '$reportedBy',
          totalReported: { $sum: 1 },
          claimedCount: {
            $sum: { $cond: ['$isClaimed', 1, 0] }
          },
          verifiedCount: {
            $sum: { $cond: ['$isVerified', 1, 0] }
          }
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' },
      {
        $project: {
          email: '$user.email',
          role: '$user.role',
          totalReported: 1,
          claimedCount: 1,
          verifiedCount: 1
        }
      },
      {
        $sort: { totalReported: -1 }
      }
    ]);

    res.json(stats);
  } catch (err) {
    console.error('Error getting reporting stats:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE item (admin only)
app.delete('/api/items/:id', auth, isAdmin, async (req, res) => {
  try {
    const item = await Item.findByIdAndDelete(req.params.id);
    if (!item) return res.status(404).json({ message: 'Item not found' });

    res.json({ message: 'Item deleted successfully' });
  } catch (err) {
    console.error('Error deleting item:', err.message);
    res.status(500).json({ message: 'Server error' });
  }
});
app.get('/api/admin/user-stats', auth, isAdmin, async (req, res) => {
  try {
    const stats = await Item.aggregate([
      {
        $group: {
          _id: "$reportedBy",
          totalReported: { $sum: 1 },
          lostCount: { $sum: { $cond: [{ $eq: ["$status", "lost"] }, 1, 0] } },
          foundCount: { $sum: { $cond: [{ $eq: ["$status", "found"] }, 1, 0] } },
          claimedCount: { $sum: { $cond: ["$isClaimed", 1, 0] } }
        }
      },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: "$user" },
      {
        $project: {
          email: "$user.email",
          role: "$user.role",
          totalReported: 1,
          lostCount: 1,
          foundCount: 1,
          claimedCount: 1
        }
      },
      { $sort: { totalReported: -1 } }
    ]);

    res.json(stats);
  } catch (err) {
    console.error('Error fetching user stats:', err);
    res.status(500).json({ message: 'Server error' });
  }
});



// Start the server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});