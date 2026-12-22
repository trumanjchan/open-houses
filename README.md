# Open Houses

Open Houses was built for realtors to share a list of properties their client may like to tour in a day, by simply sending a link.

On the site a user can search for property with filters such as only show properties with upcoming open house dates. Users can create an account and sign in to save properties to a list, and share each list as a link. A user can organize their lists by day and open house times, effectively creating a scheduling list for back-to-back tours.

[Watch Demo Video](https://youtu.be/3FRwNxaDOxM?si=h2Hrg4XtLG4vLo_x)

## Features
- Private profile page for saved lists (registered users)
- Shareable lists (registered users can make)
- Hashed passwords (bcrypt)
- Persistent sessions (jose JWT - HttpOnly cookie)
- Pagination
- Client-side caching
- Lazy loading (Intersection Observer)

---

<details>

<summary>Local Development</summary>

### Run locally

Node v24+
```
git clone https://github.com/trumanjchan/open-houses.git
npm install
npm start
```

Your `.env` file should have variables:
```
REALTY_API_KEY

DB_HOST
DB_PORT
DB_USERNAME
DB_PASSWORD
DB_DATABASE

JWT_SECRET
NODE_ENV
```
> JWT_SECRET is manually generated through:<br>```node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"```

Navigate to `http://localhost:3000/`

</details>