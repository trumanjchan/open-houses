const dotenv = require("dotenv");
const express = require("express");
const bcrypt = require("bcrypt");
const { SignJWT, jwtVerify } = require("jose");
const cookieParser = require("cookie-parser");
const path = require("path");

const app = express();
const port = 3000;

dotenv.config();
const { db, connectToDB } = require('./services/tidb');
const saltRounds = 10;
const jwtSecret = new TextEncoder().encode(process.env.JWT_SECRET);
const { getResults } = require('./services/zillow-realtyapi');


app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(cookieParser());

(async () => {
    try {
        await connectToDB();
        await db.query("SELECT 1");

        setInterval(async () => {
            try {
                await db.query('SELECT 1');
                console.log("Pinged DB to keep it warm");
            } catch (err) {
                console.error("Ping failed:", err);
            }
        }, 4 * 60 * 1000);


		app.get("/api/user/me", async (req, res) => {
			const token = req.cookies.token;
			if (!token) {
				return res.status(401).json({ error: 'Not logged in' });
			}

			try {
				const { payload } = await jwtVerify(token, jwtSecret, {
					algorithms: ['HS256'],
				});

				const [lists] = await db.query(
					`
					SELECT *
					FROM lists
					WHERE user_id = ?
					`,
					[payload.sub]
				);

				res.json({
					user: {
						id: payload.sub,
						name: payload.name
					},
					lists
				});
			} catch (error) {
				if (error.code?.startsWith('ERR_JW')) {
					return res.status(401).json({ error: 'Invalid or expired token' });
				}

				console.error('API route error:', error);
				res.status(500).json({ error: 'Failed to search' });
			}
		});

		app.post("/api/login", async (req, res) => {
			try {
				const { username, password } = req.body;

				const [user] = await db.query(`SELECT * FROM users WHERE name = ?`, [username]);

				const nick = username;
				const normalized = nick.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
                const isAscii = /^[A-Za-z0-9\s\-]+$/.test(normalized);
                const byteLength = new TextEncoder().encode(nick).length;

				if ((nick === nick.trim()) && (normalized && isAscii) && (nick.length <= 20) && (byteLength <= 80)) {
					if (user.length > 0) {
						const bool = bcrypt.compareSync(password, user[0].password);
						if (bool) {
							const token = await new SignJWT({ name: user[0].name })
								.setProtectedHeader({ alg: 'HS256' })
								.setSubject(String(user[0].id))
								.setIssuedAt()
								.setExpirationTime('1h')
								.sign(jwtSecret);
							
							res.cookie('token', token, {
								httpOnly: true,
								secure: process.env.NODE_ENV === 'production',
								sameSite: 'lax',
								path: "/",
								maxAge: 1 * 60 * 60 * 1000,
							});

							const [lists] = await db.query(`SELECT * FROM lists WHERE user_id = ?`, [user[0].id]);

							res.json({
								user: {
									id: user[0].id,
									name: user[0].name
								},
								lists
							});
							console.log("User logged in:", nick);
						} else {
							return res.status(401).json({ error: "Incorrect password" });
						}
					} else {
						const hash = bcrypt.hashSync(password, saltRounds);

						const [insertResult] = await db.query(`INSERT INTO users (name, password) VALUES (?, ?)`, [nick, hash]);
						const [lists] = await db.query(`SELECT * FROM lists WHERE user_id = ?`, [insertResult.insertId]);

						const token = await new SignJWT({ name: nick })
							.setProtectedHeader({ alg: 'HS256' })
							.setSubject(String(insertResult.insertId))
							.setIssuedAt()
							.setExpirationTime('1h')
							.sign(jwtSecret);
						
						res.cookie('token', token, {
							httpOnly: true,
							secure: process.env.NODE_ENV === 'production',
							sameSite: 'lax',
							path: "/",
							maxAge: 1 * 60 * 60 * 1000,
						});

						res.json({
							user: {
								id: insertResult.insertId,
								name: nick
							},
							lists
						});
						console.log("New user registered:", nick);
					}
				}
			} catch (error) {
				console.error('API route error:', error);
				res.status(500).json({ error: 'Failed to login' });
			}
		});

		app.post("/api/logout", async (req, res) => {
			res.clearCookie("token", {
				httpOnly: true,
				secure: process.env.NODE_ENV === "production",
				sameSite: "lax",
				path: "/"
			});

			res.status(200).json({
				message: "Logged out successfully"
			});
		});

		app.post("/api/search", async (req, res) => {
			try {
				const { location, page, min, max, tourOpenHouse, tour3D } = req.body;

				const result = await getResults(location, page, min, max, tourOpenHouse, tour3D);
				res.json(result);
			} catch (error) {
				console.error('API route error:', error);
				res.status(500).json({ error: 'Failed to search' });
			}
		});

		app.post("/api/lists/save-list", async (req, res) => {
			const token = req.cookies.token;
			if (!token) {
				return res.status(401).json({ error: 'Not logged in' });
			}

			try {
				const { payload } = await jwtVerify(token, jwtSecret, {
					algorithms: ['HS256'],
				});

				const { title, slug, list } = req.body;

				const [result] = await db.query(`INSERT INTO lists (user_id, title, slug, list) VALUES (?, ?, ?, ?)`, [payload.sub, title, slug, JSON.stringify(list)]);

				res.json({
					id: result.insertId,
					user_id: payload.sub,
					title,
					slug,
					list
				});
			} catch (error) {
				if (error.code?.startsWith('ERR_JW')) {
					return res.status(401).json({ error: 'Invalid or expired token' });
				}

				console.error('API route error:', error);
				if (error.code === 'ER_DUP_ENTRY') {
					res.status(409).json({ error: 'You already have a list with this title.' });
				} else {
					res.status(500).json({ error: 'Failed to save list' });
				}
			}
		});

		app.get("/api/:name/:slug", async (req, res) => {
			try {
				const { name, slug } = req.params;

				const [rows] = await db.query(
					`
					SELECT lists.title, lists.list
					FROM lists
					JOIN users ON lists.user_id = users.id
					WHERE users.name = ?
					AND lists.slug = ?
					`,
					[name, slug]
				);

				res.json(rows[0]);
			} catch (error) {
				console.error('API route error:', error);
				res.status(500).json({ error: 'Failed to fetch endpoint' });
			}
		});

		app.get("/:name/:slug", async (req, res) => {
			res.sendFile(path.join(__dirname, "public", "index.html"));
		});

		app.delete("/api/lists/:listId", async (req, res) => {
			const token = req.cookies.token;
			if (!token) {
				return res.status(401).json({ error: 'Not logged in' });
			}
			
			try {
				const { payload } = await jwtVerify(token, jwtSecret, {
					algorithms: ['HS256'],
				});

				const { listId } = req.params;

				const [result] = await db.query(
					`
					DELETE FROM lists
					WHERE user_id = ? AND id = ?
					`,
					[payload.sub, listId]
				);

				res.json(result);
			} catch (error) {
				if (error.code?.startsWith('ERR_JW')) {
					return res.status(401).json({ error: 'Invalid or expired token' });
				}

				console.error('API route error:', error);
				res.status(500).json({ error: 'Failed to delete list' });
			}
		});

		app.listen(port, () => {
			console.log(`Server listening on port ${port}`);
		});

	} catch (err) {
        console.error('Failed to start server due to DB error:', err);
        process.exit(1);
    }
})();