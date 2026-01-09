# FamilyLAN - Family File Transfer

A peer-to-peer file sharing application for families, inspired by AirDrop. Transfer files securely between family members across the internet using WebRTC.

## Features

- 🏠 **Family Rooms** - Join a shared room with a simple code
- 📡 **P2P Transfer** - Files go directly between devices, not through servers
- 🔒 **Secure** - WebRTC encryption for all transfers
- 📱 **Responsive** - Works on desktop and mobile browsers
- 🌐 **Cross-Network** - Works across different households/networks

## Quick Start

### 1. Database Setup

Run the `schema.sql` file in your MySQL database:

```sql
-- Connect to your MySQL and run:
SOURCE /path/to/schema.sql;
```

Or copy and paste the contents into phpMyAdmin.

### 2. Configure Database Connection

Edit `config.php` with your hosting provider's database credentials:

```php
define('DB_HOST', 'localhost');
define('DB_NAME', 'your_database_name');
define('DB_USER', 'your_username');
define('DB_PASS', 'your_password');
```

### 3. Upload to Hosting

Upload all files to your web hosting under a `/familyLAN/` folder:

```
your-website.com/
└── familyLAN/
    ├── api.php
    ├── config.php
    ├── index.html
    ├── style.css
    ├── app.js
    ├── webrtc.js
    ├── file-transfer.js
    └── schema.sql (can delete after DB setup)
```

### 4. Access the App

Open `https://your-website.com/familyLAN/` in your browser.

## How to Use

1. **Open the app** on both devices (sender and receiver)
2. **Join the same room** using a family code (e.g., `garcia-family`)
3. **Enter your name** so family members can identify you
4. **Drop or select files** to send
5. **Choose the recipient** from the family members list
6. **Click Send** - files transfer directly to them!

## File Structure

| File | Description |
|------|-------------|
| `index.html` | Main UI |
| `style.css` | Dark theme styling |
| `app.js` | Room/peer management |
| `webrtc.js` | P2P connection handling |
| `file-transfer.js` | File chunking and transfer |
| `api.php` | Signaling server |
| `config.php` | Database configuration |
| `schema.sql` | MySQL table definitions |

## Technical Details

- **Signaling**: PHP + MySQL for WebRTC signaling
- **P2P**: WebRTC DataChannel for direct file transfer
- **NAT Traversal**: Google STUN servers
- **Chunking**: 16KB chunks for reliable transfer

## Browser Support

Works in all modern browsers:
- Chrome/Edge 80+
- Firefox 75+
- Safari 13+

## Troubleshooting

**Peers can't connect?**
- Ensure both are using HTTPS (WebRTC requires secure context)
- Some strict firewalls may block P2P connections

**Files not transferring?**
- Check browser console for errors
- Try with smaller files first

**Database errors?**
- Verify `config.php` credentials
- Ensure tables are created from `schema.sql`

## License

MIT License - Free for personal and family use.
