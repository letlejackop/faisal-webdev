# Faisal — Freelance Full-Stack Web Developer (Riyadh)

Source of the portfolio site and its live demo projects.

Live: https://letlejackop.github.io/faisal-webdev/

- `index.html` — Arabic (default) · `en/index.html` — English
- `demos/coffee/` — landing page with a working cart and checkout flow (demo)
- `demos/dashboard/` — e-commerce admin dashboard, hand-drawn SVG charts (demo)
- `demos/booking/` — clinic appointment booking app with a staff view (demo)

Everything is static HTML, CSS and vanilla JavaScript: no build step, no dependencies.

## Run locally

The dashboard and booking demos use ES modules, which browsers only load over http(s), so serve the folder instead of opening the files directly:

```
python -m http.server 8765
```

Then open http://localhost:8765/.

## Tests

The booking and dashboard demos keep their business logic in pure modules with Node tests (Node 22+):

```
cd demos/booking && node --test "_tests/*.test.mjs"
```

## Notes

The demos use fictional brands and generated mock data. Nothing is sent to a server.

AI coding tools were used to speed up implementation; design decisions, review and testing are done by the engineer, who is responsible for everything shipped here.
