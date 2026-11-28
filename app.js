/* =========================================================================
   ParkEase — Basic HTML Prototype
   Vanilla JS. No build step. No backend. Sample data + localStorage.
   Slot status is DERIVED from availability + bookings (never stored).
   ========================================================================= */

(function () {
  "use strict";

  var STORAGE_KEY = "parease_prototype_v1";

  /* ----------------------------- Sample data ----------------------------- */

  var SAMPLE_LOCATIONS = [
    { id: "l1", name: "City Mall Parking", address: "123 Main Street, Springfield", lat: 51.501, lng: -0.124, ownerId: "owner1", ownerName: "City Mall", type: "mall", pricePerHour: 2.5, slotCount: 12, opening: { open: "08:00", close: "22:00" }, description: "Multi-storey mall parking with covered spaces.", vehicleTypes: ["car", "motorcycle"] },
    { id: "l2", name: "Downtown Office Garage", address: "45 Business Ave, Springfield", lat: 51.505, lng: -0.09, ownerId: "owner1", ownerName: "Downtown Offices", type: "office", pricePerHour: 3.0, slotCount: 10, opening: { open: "07:00", close: "20:00" }, description: "Office garage, secure, near public transit.", vehicleTypes: ["car"] },
    { id: "l3", name: "Greenfield College Campus", address: "9 Campus Road, Springfield", lat: 51.49, lng: -0.13, ownerId: "owner2", ownerName: "Greenfield College", type: "college", pricePerHour: 1.5, slotCount: 16, opening: { open: "06:00", close: "23:00" }, description: "Student and visitor parking on campus.", vehicleTypes: ["car", "motorcycle", "bicycle"] },
    { id: "l4", name: "Maple Street Home Lot", address: "78 Maple Street, Springfield", lat: 51.503, lng: -0.11, ownerId: "owner3", ownerName: "J. Rivera", type: "individual", pricePerHour: 1.0, slotCount: 3, opening: { open: "00:00", close: "23:59" }, description: "Private driveway sharing, owner nearby.", vehicleTypes: ["car"] }
  ];

  function makeSlots(locId, count, price, type) {
    var arr = [];
    for (var i = 1; i <= count; i++) {
      arr.push({ id: locId + "-s" + i, number: "S" + i, pricePerHour: price, vehicleType: type, isAvailable: true });
    }
    return arr;
  }

  SAMPLE_LOCATIONS.forEach(function (l) {
    l.slots = makeSlots(l.id, l.slotCount, l.pricePerHour, l.vehicleTypes[0] || "car");
  });

  /* ------------------------------- State -------------------------------- */

  function freshState() {
    var now = new Date();
    var locs = JSON.parse(JSON.stringify(SAMPLE_LOCATIONS));
    return {
      locations: locs,
      bookings: [
        // seed bookings so you can see yellow + red slots in the demo
        { id: "seed-inuse", slotId: "l1-s3", locationId: "l1", driverId: "demo-driver", startTime: new Date(now.getTime() - 30 * 60000).toISOString(), endTime: new Date(now.getTime() + 60 * 60000).toISOString(), status: "checked_in", totalPrice: 5, createdAt: new Date().toISOString() },
        { id: "seed-booked", slotId: "l1-s5", locationId: "l1", driverId: "someone-else", startTime: new Date(now.getTime() + 120 * 60000).toISOString(), endTime: new Date(now.getTime() + 240 * 60000).toISOString(), status: "confirmed", totalPrice: 10, createdAt: new Date().toISOString() }
      ],
      currentUser: null
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* fall through */ }
    return freshState();
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
  }

  var state = loadState();

  // UI-only (not persisted)
  var slotFilter = "all";
  var selectedSlotId = null;
  var selectedLocationId = null;
  var searchQuery = "";
  var filterVehicle = "all";
  var filterPriceMax = "";
  var filterAvailableOnly = false;

  /* ------------------------------ Helpers ------------------------------- */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function findLocation(id) {
    return state.locations.filter(function (l) { return l.id === id; })[0] || null;
  }

  function findSlotGlobal(slotId) {
    for (var i = 0; i < state.locations.length; i++) {
      var s = state.locations[i].slots.filter(function (x) { return x.id === slotId; })[0];
      if (s) return s;
    }
    return null;
  }

  function parseHash() {
    return location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  }

  function money(n) { return "$" + (Math.round(n * 100) / 100).toFixed(2); }

  /* --------------------------- Slot status ------------------------------ */
  /* Derived: unavailable > in_use > booked > empty. Nothing stored.        */

  function slotStatus(slot) {
    if (!slot.isAvailable) return "unavailable";
    var now = new Date();
    var active = state.bookings.filter(function (b) {
      return b.slotId === slot.id && b.status !== "cancelled" && b.status !== "completed";
    });
    var inUse = active.some(function (b) { return b.status === "checked_in"; });
    if (inUse) return "in_use";
    var booked = active.some(function (b) {
      if (b.status !== "confirmed") return false;
      return new Date(b.endTime) > now; // current or upcoming reservation
    });
    if (booked) return "booked";
    return "empty";
  }

  function statusLabel(st) {
    return { empty: "Empty", booked: "Booked", in_use: "In use", unavailable: "Unavailable" }[st] || st;
  }

  /* --------------------------- Booking logic ---------------------------- */

  function overlaps(aStart, aEnd, bStart, bEnd) { return aStart < bEnd && bStart < aEnd; }

  function isSlotFree(slot, start, end) {
    if (!slot.isAvailable) return false;
    return !state.bookings.some(function (b) {
      if (b.slotId !== slot.id) return false;
      if (b.status === "cancelled" || b.status === "completed") return false;
      return overlaps(start, end, new Date(b.startTime), new Date(b.endTime));
    });
  }

  function toMinutes(hhmm) { var p = hhmm.split(":"); return (+p[0]) * 60 + (+p[1]); }

  function withinOperatingHours(loc, start, end) {
    if (!loc.opening) return true;
    if (start.toDateString() !== end.toDateString()) return false; // simple prototype: same-day booking
    var open = toMinutes(loc.opening.open), close = toMinutes(loc.opening.close);
    var st = start.getHours() * 60 + start.getMinutes(), en = end.getHours() * 60 + end.getMinutes();
    return st >= open && en <= close && st < en;
  }

  function bookSlot(locationId, slotId, start, end) {
    var loc = findLocation(locationId);
    var slot = findSlotGlobal(slotId);
    if (!loc || !slot) return { ok: false, msg: "Parking slot not found." };
    if (!slot.isAvailable) return { ok: false, msg: "This slot is unavailable." };
    if (!(start < end)) return { ok: false, msg: "End time must be after start time." };
    if (start.getTime() < Date.now() - 60000) return { ok: false, msg: "Start time can't be in the past." };
    if (!withinOperatingHours(loc, start, end)) return { ok: false, msg: "Outside this location's operating hours (" + loc.opening.open + "–" + loc.opening.close + ")." };
    if (!isSlotFree(slot, start, end)) return { ok: false, msg: "This slot is already reserved for an overlapping time." };

    var hours = (end - start) / 36e5;
    var total = +(hours * slot.pricePerHour).toFixed(2);
    var booking = {
      id: "b" + Date.now(),
      slotId: slot.id,
      locationId: loc.id,
      driverId: (state.currentUser && state.currentUser.id) || "guest",
      driverName: (state.currentUser && state.currentUser.name) || "Guest",
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      status: "confirmed",
      totalPrice: total,
      createdAt: new Date().toISOString()
    };
    state.bookings.push(booking);
    saveState();
    return { ok: true, booking: booking };
  }

  function setBookingStatus(id, status) {
    state.bookings.forEach(function (b) { if (b.id === id) b.status = status; });
    saveState();
  }

  function cancelBooking(id) { setBookingStatus(id, "cancelled"); }

  function toggleBlock(slotId, block) {
    var s = findSlotGlobal(slotId);
    if (s) { s.isAvailable = !block; saveState(); }
  }

  /* ------------------------------ Views --------------------------------- */

  function locationCard(l) {
    var empty = l.slots.filter(function (s) { return slotStatus(s) === "empty"; }).length;
    return '' +
      '<div class="card">' +
        '<h3 style="margin:.2rem 0">' + esc(l.name) + '</h3>' +
        '<p class="muted" style="margin:.2rem 0">' + esc(l.address) + '</p>' +
        '<p><span class="badge">' + esc(l.type) + '</span> <strong>' + money(l.pricePerHour) + '/hr</strong></p>' +
        '<p class="muted">' + empty + ' / ' + l.slots.length + ' slots empty · ' + esc(l.opening.open) + '–' + esc(l.opening.close) + '</p>' +
        '<a class="btn" href="#location/' + l.id + '">View slots</a>' +
      '</div>';
  }

  function renderHome() {
    var featured = state.locations.slice(0, 3);
    return '' +
      '<section class="hero">' +
        '<h1>🅿️ ParkEase</h1>' +
        '<p>Find and book parking spaces from malls, offices, colleges, and neighbors. Basic HTML prototype.</p>' +
        '<form data-form="search" class="row" style="margin-top:1rem">' +
          '<div><input name="q" placeholder="Search mall, office, address…" /></div>' +
          '<button class="btn" type="submit">Search</button>' +
        '</form>' +
      '</section>' +
      '<section>' +
        '<h2>Featured parking</h2>' +
        '<div class="cards">' + featured.map(locationCard).join("") + '</div>' +
      '</section>' +
      '<section class="card"><h3>How it works</h3>' +
        '<ol>' +
          '<li>Search for parking near you.</li>' +
          '<li>Pick an available slot + time.</li>' +
          '<li>Book it. Check in when you arrive, check out when you leave.</li>' +
          '<li>Owners list spaces and manage bookings.</li>' +
        '</ol>' +
      '</section>';
  }

  function visibleLocations() {
    var q = searchQuery.trim().toLowerCase();
    return state.locations.filter(function (l) {
      if (q && !(l.name.toLowerCase().indexOf(q) >= 0 || l.address.toLowerCase().indexOf(q) >= 0 || l.type.toLowerCase().indexOf(q) >= 0)) return false;
      if (filterVehicle !== "all" && l.vehicleTypes.indexOf(filterVehicle) < 0) return false;
      if (filterPriceMax !== "" && l.pricePerHour > Number(filterPriceMax)) return false;
      if (filterAvailableOnly && !l.slots.some(function (s) { return slotStatus(s) === "empty"; })) return false;
      return true;
    });
  }

  function renderSearch() {
    var list = visibleLocations();
    return '' +
      '<h2>Find parking</h2>' +
      '<form data-form="searchFilters" class="card">' +
        '<div class="row">' +
          '<div><label>Location</label><input name="q" value="' + esc(searchQuery) + '" placeholder="Address or name" /></div>' +
          '<div><label>Vehicle</label><select name="vehicle">' +
            '<option value="all">Any</option>' +
            '<option value="car"' + (filterVehicle === "car" ? " selected" : "") + '>Car</option>' +
            '<option value="motorcycle"' + (filterVehicle === "motorcycle" ? " selected" : "") + '>Motorcycle</option>' +
            '<option value="bicycle"' + (filterVehicle === "bicycle" ? " selected" : "") + '>Bicycle</option>' +
          '</select></div>' +
          '<div><label>Max price / hr</label><input name="maxPrice" type="number" min="0" step="0.5" value="' + esc(filterPriceMax) + '" placeholder="e.g. 3" /></div>' +
          '<div style="flex:0 0 auto"><label style="visibility:hidden">x</label><button class="btn" type="submit">Apply</button></div>' +
        '</div>' +
      '</form>' +
      '<p class="muted">' + list.length + ' location(s)</p>' +
      '<div class="cards">' + (list.length ? list.map(locationCard).join("") : '<p class="muted">No parking matches. Try clearing filters.</p>') + '</div>';
  }

  function slotCard(loc, s) {
    var st = slotStatus(s);
    var disabled = st === "unavailable" ? " disabled" : "";
    return '<button type="button" class="slot ' + st + (selectedSlotId === s.id ? " selected" : "") + '" data-action="selectSlot" data-id="' + s.id + '"' + disabled + '>' +
      '<strong>' + esc(s.number) + '</strong><br>' + statusLabel(st) + '<br>' + money(s.pricePerHour) + '/hr' +
      '</button>';
  }

  function renderLocation(id) {
    var loc = findLocation(id);
    if (!loc) return '<p class="card">Location not found. <a href="#search">Back to search</a></p>';

    var order = ["all", "empty", "booked", "in_use", "unavailable"];
    var slots = loc.slots.filter(function (s) { return slotFilter === "all" || slotStatus(s) === slotFilter; });
    var selected = selectedSlotId ? findSlotGlobal(selectedSlotId) : null;
    var selInThisLoc = selected && loc.slots.some(function (s) { return s.id === selected.id; });

    return '' +
      '<p class="muted"><a href="#search">← Back to search</a></p>' +
      '<div class="card">' +
        '<h2 style="margin:.2rem 0">' + esc(loc.name) + '</h2>' +
        '<p class="muted">' + esc(loc.address) + '</p>' +
        '<p><span class="badge">' + esc(loc.type) + '</span> <strong>' + money(loc.pricePerHour) + '/hr</strong> · ' + esc(loc.opening.open) + '–' + esc(loc.opening.close) + '</p>' +
        '<p>' + esc(loc.description) + '</p>' +
        '<p class="muted">🗺️ Map (Leaflet + OpenStreetMap) in the full version. Coordinates: ' + loc.lat + ', ' + loc.lng + '</p>' +
      '</div>' +
      '<div class="card">' +
        '<h3>Parking slots</h3>' +
        '<div class="legend">' +
          '<span><i class="dot empty"></i>Empty</span>' +
          '<span><i class="dot booked"></i>Booked</span>' +
          '<span><i class="dot in_use"></i>In use</span>' +
          '<span><i class="dot unavailable"></i>Unavailable</span>' +
        '</div>' +
        '<div class="row" style="margin:.5rem 0">' +
          order.map(function (f) { return '<button type="button" class="btn ' + (slotFilter === f ? "" : "secondary") + '" data-action="filter" data-filter="' + f + '">' + f + '</button>'; }).join("") +
        '</div>' +
        '<div class="slots">' + (slots.length ? slots.map(function (s) { return slotCard(loc, s); }).join("") : '<p class="muted">No slots match this filter.</p>') + '</div>' +
      '</div>' +
      renderBookingForm(loc, selInThisLoc ? selected : null);
  }

  function renderBookingForm(loc, slot) {
    if (!slot) return '<div class="card"><p class="muted">Select an available (green) slot to book.</p></div>';
    return '<div class="card">' +
      '<h3>Book ' + esc(slot.number) + '</h3>' +
      '<p class="muted">' + money(slot.pricePerHour) + '/hr · ' + esc(slot.vehicleType) + '</p>' +
      '<form data-form="book" data-location="' + loc.id + '">' +
        '<input type="hidden" name="slotId" value="' + slot.id + '" />' +
        '<div class="row">' +
          '<div><label>Date</label><input type="date" name="date" required /></div>' +
          '<div><label>Start</label><input type="time" name="start" required /></div>' +
          '<div><label>End</label><input type="time" name="end" required /></div>' +
        '</div>' +
        '<button class="btn success block" type="submit" style="margin-top:.75rem">Confirm booking</button>' +
      '</form>' +
    '</div>';
  }

  function findBooking(id) { return state.bookings.filter(function (b) { return b.id === id; })[0] || null; }

  function renderBooking(bookingId) {
    var b = findBooking(bookingId);
    if (!b) return '<p class="card">Booking not found.</p>';
    var loc = findLocation(b.locationId);
    var slot = findSlotGlobal(b.slotId);
    var active = b.status !== "cancelled" && b.status !== "completed";
    return '' +
      '<div class="card">' +
        '<h2>✅ Booking confirmation</h2>' +
        '<p><strong>' + esc(loc ? loc.name : "Location") + '</strong> · slot ' + esc(slot ? slot.number : "") + '</p>' +
        '<p>📅 ' + new Date(b.startTime).toLocaleString() + ' → ' + new Date(b.endTime).toLocaleString() + '</p>' +
        '<p>Status: <span class="badge">' + esc(b.status) + '</span></p>' +
        '<p><strong>Total: ' + money(b.totalPrice) + '</strong> (payment: cash-on-arrival / simulated)</p>' +
        '<p class="muted">Booking ID: ' + esc(b.id) + '</p>' +
        '<div class="row" style="margin-top:1rem">' +
          (active ? '<button class="btn success" data-action="checkin" data-id="' + b.id + '">Check in</button>' : "") +
          (b.status === "checked_in" ? '<button class="btn" data-action="checkout" data-id="' + b.id + '">Check out</button>' : "") +
          (active ? '<button class="btn danger" data-action="cancel" data-id="' + b.id + '">Cancel booking</button>' : "") +
          '<a class="btn secondary" href="#bookings">My bookings</a>' +
        '</div>' +
      '</div>';
  }

  function bookingRow(b) {
    var loc = findLocation(b.locationId);
    var slot = findSlotGlobal(b.slotId);
    return '<div class="card">' +
      '<strong>' + esc(loc ? loc.name : "Location") + '</strong> · slot ' + esc(slot ? slot.number : "") +
      ' · <span class="badge">' + esc(b.status) + '</span><br>' +
      '<span class="muted">' + new Date(b.startTime).toLocaleString() + ' → ' + new Date(b.endTime).toLocaleString() + ' · ' + money(b.totalPrice) + '</span>' +
      '<div style="margin-top:.5rem"><a class="btn secondary" href="#booking/' + b.id + '">Open</a></div>' +
    '</div>';
  }

  function renderBookings() {
    var mine = state.bookings.filter(function (b) { return b.driverId === ((state.currentUser && state.currentUser.id) || "guest"); });
    var now = new Date();
    var current = mine.filter(function (b) { return b.status === "checked_in"; });
    var upcoming = mine.filter(function (b) { return b.status === "confirmed" && new Date(b.endTime) > now; });
    var past = mine.filter(function (b) { return b.status === "completed" || b.status === "cancelled" || (b.status === "confirmed" && new Date(b.endTime) <= now); });
    function section(title, arr) { return '<h3>' + title + '</h3>' + (arr.length ? arr.map(bookingRow).join("") : '<p class="muted">None.</p>'); }
    return '<h2>My bookings</h2>' + section("Current", current) + section("Upcoming", upcoming) + section("Past", past);
  }

  /* --------------------------- Owner views ------------------------------ */

  function renderOwner() {
    var u = state.currentUser;
    if (!u || u.role !== "owner") {
      return '<div class="card"><h2>Owner dashboard</h2><p>Log in as an owner to manage parking.</p>' +
        '<button class="btn" data-action="demo-owner">Login as demo owner</button> ' +
        '<a class="btn secondary" href="#register">Register as owner</a></div>';
    }
    var owned = state.locations.filter(function (l) { return l.ownerId === u.id; });
    var ownedIds = owned.map(function (l) { return l.id; });
    var myBookings = state.bookings.filter(function (b) { return ownedIds.indexOf(b.locationId) >= 0; });
    var earnings = myBookings.filter(function (b) { return b.status === "completed" || b.status === "checked_in"; }).reduce(function (s, b) { return s + b.totalPrice; }, 0);

    var addLocationForm =
      '<form data-form="addLocation" class="card">' +
        '<h3>Add a parking location</h3>' +
        '<div class="row">' +
          '<div><label>Name</label><input name="name" required /></div>' +
          '<div><label>Type</label><select name="type"><option value="mall">Mall</option><option value="office">Office</option><option value="college">College</option><option value="individual">Individual</option><option value="organization">Organization</option></select></div>' +
        '</div>' +
        '<div><label>Address</label><input name="address" required /></div>' +
        '<div class="row">' +
          '<div><label>Price / hour</label><input name="price" type="number" min="0" step="0.5" value="1" /></div>' +
          '<div><label>Opens</label><input name="open" type="time" value="08:00" /></div>' +
          '<div><label>Closes</label><input name="close" type="time" value="22:00" /></div>' +
        '</div>' +
        '<div><label>Description</label><textarea name="description" rows="2"></textarea></div>' +
        '<button class="btn" type="submit">Add location</button>' +
      '</form>';

    var locationsHtml = owned.length ? owned.map(function (l) {
      var slotsHtml = l.slots.length ? l.slots.map(function (s) {
        var st = slotStatus(s);
        return '<div class="card" style="margin:.4rem 0">' +
          '<strong>' + esc(s.number) + '</strong> · ' + money(s.pricePerHour) + '/hr · <span class="badge">' + statusLabel(st) + '</span> · ' + esc(s.vehicleType) +
          '<div style="margin-top:.4rem">' +
            (s.isAvailable
              ? '<button class="btn secondary" data-action="block" data-id="' + s.id + '">Block</button>'
              : '<button class="btn success" data-action="unblock" data-id="' + s.id + '">Unblock</button>') +
          '</div></div>';
      }).join("") : '<p class="muted">No slots yet.</p>';

      return '<div class="card">' +
        '<h3>' + esc(l.name) + '</h3><p class="muted">' + esc(l.address) + '</p>' +
        '<p><a class="btn secondary" href="#location/' + l.id + '">View</a></p>' +
        '<details><summary>Slots (' + l.slots.length + ')</summary>' + slotsHtml +
          '<form data-form="addSlot" data-location="' + l.id + '" class="card">' +
            '<h4>Add a slot</h4>' +
            '<div class="row">' +
              '<div><label>Slot number</label><input name="number" placeholder="A1" required /></div>' +
              '<div><label>Price / hour</label><input name="price" type="number" min="0" step="0.5" value="' + l.pricePerHour + '" /></div>' +
              '<div><label>Vehicle</label><select name="vehicleType"><option value="car">Car</option><option value="motorcycle">Motorcycle</option><option value="bicycle">Bicycle</option></select></div>' +
            '</div><button class="btn" type="submit">Add slot</button>' +
          '</form>' +
        '</details>' +
      '</div>';
    }).join("") : '<p class="muted">No locations yet. Add one above.</p>';

    var bookingsHtml = myBookings.length ? myBookings.map(bookingRow).join("") : '<p class="muted">No bookings yet.</p>';

    return '<h2>Owner dashboard</h2>' +
      '<div class="card"><strong>Logged in:</strong> ' + esc(u.name) + ' · owner</div>' +
      '<div class="card"><h3>Earnings (basic)</h3><p style="font-size:1.5rem"><strong>' + money(earnings) + '</strong></p><p class="muted">Completed + in-use bookings on your locations.</p></div>' +
      addLocationForm +
      '<h3>Your locations</h3>' + locationsHtml +
      '<h3>Bookings on your locations</h3>' + bookingsHtml;
  }

  /* ------------------------------- Auth --------------------------------- */

  function renderLogin() {
    return '<div class="card" style="max-width:420px;margin:1rem auto">' +
      '<h2>Log in</h2>' +
      '<p class="muted">Prototype login — no password check. Real Supabase Auth in the full version.</p>' +
      '<form data-form="login">' +
        '<label>Email</label><input type="email" name="email" required />' +
        '<label>Name</label><input name="name" placeholder="Your name" />' +
        '<label>Role</label><select name="role"><option value="driver">Driver</option><option value="owner">Parking owner</option></select>' +
        '<button class="btn block" type="submit" style="margin-top:.75rem">Log in</button>' +
      '</form>' +
      '<div class="row" style="margin-top:1rem">' +
        '<button class="btn secondary" data-action="demo-driver">Demo driver</button>' +
        '<button class="btn secondary" data-action="demo-owner">Demo owner</button>' +
      '</div></div>';
  }

  function renderRegister() {
    return '<div class="card" style="max-width:420px;margin:1rem auto">' +
      '<h2>Register</h2>' +
      '<p class="muted">Prototype registration. An owner can also be a driver.</p>' +
      '<form data-form="register">' +
        '<label>Name</label><input name="name" required />' +
        '<label>Email</label><input type="email" name="email" required />' +
        '<label>Role</label><select name="role"><option value="driver">Driver</option><option value="owner">Parking owner</option></select>' +
        '<button class="btn block" type="submit" style="margin-top:.75rem">Create account</button>' +
      '</form></div>';
  }

  function renderProfile() {
    var u = state.currentUser;
    if (!u) return '<div class="card"><h2>Profile</h2><p>Not logged in.</p><a class="btn" href="#login">Log in</a></div>';
    return '<div class="card"><h2>Profile &amp; settings</h2>' +
      '<p><strong>Name:</strong> ' + esc(u.name) + '</p>' +
      '<p><strong>Email:</strong> ' + esc(u.email) + '</p>' +
      '<p><strong>Role:</strong> ' + esc(u.role) + '</p>' +
      '<button class="btn danger" data-action="logout">Log out</button></div>';
  }

  /* ------------------------------ Router -------------------------------- */

  var app = document.getElementById("app");

  function render() {
    var parts = parseHash();
    var view = parts[0] || "home";
    var html;

    if (view === "home") html = renderHome();
    else if (view === "search") html = renderSearch();
    else if (view === "location" && parts[1]) { html = renderLocation(parts[1]); }
    else if (view === "booking" && parts[1]) html = renderBooking(parts[1]);
    else if (view === "bookings") html = renderBookings();
    else if (view === "owner") html = renderOwner();
    else if (view === "login") html = renderLogin();
    else if (view === "register") html = renderRegister();
    else if (view === "profile") html = renderProfile();
    else html = renderHome();

    app.innerHTML = html;
  }

  /* ------------------------------ Events -------------------------------- */

  function onClick(e) {
    var btn = e.target.closest ? e.target.closest("[data-action]") : null;
    if (!btn) return;
    var action = btn.getAttribute("data-action");
    var id = btn.getAttribute("data-id");

    if (action === "selectSlot") { selectedSlotId = id; render(); }
    else if (action === "filter") { slotFilter = btn.getAttribute("data-filter") || "all"; render(); }
    else if (action === "cancel") { cancelBooking(id); render(); }
    else if (action === "checkin") { setBookingStatus(id, "checked_in"); render(); }
    else if (action === "checkout") { setBookingStatus(id, "completed"); render(); }
    else if (action === "block") { toggleBlock(id, true); render(); }
    else if (action === "unblock") { toggleBlock(id, false); render(); }
    else if (action === "logout") { state.currentUser = null; saveState(); location.hash = "#home"; render(); }
    else if (action === "demo-driver") { state.currentUser = { id: "demo-driver", name: "Demo Driver", email: "driver@example.com", role: "driver" }; saveState(); location.hash = "#home"; render(); }
    else if (action === "demo-owner") { state.currentUser = { id: "owner1", name: "Demo Owner", email: "owner@example.com", role: "owner" }; saveState(); location.hash = "#owner"; render(); }
  }

  function onSubmit(e) {
    var form = e.target;
    if (!form || !form.tagName || form.tagName !== "FORM") return;
    var type = form.getAttribute("data-form");
    if (!type) return;
    e.preventDefault();
    var fd = new FormData(form);

    if (type === "search") {
      searchQuery = (fd.get("q") || "").toString();
      location.hash = "#search";
      render();
    }
    else if (type === "searchFilters") {
      searchQuery = (fd.get("q") || "").toString();
      filterVehicle = (fd.get("vehicle") || "all").toString();
      filterPriceMax = (fd.get("maxPrice") || "").toString();
      render();
    }
    else if (type === "book") {
      var locId = form.getAttribute("data-location");
      var slotId = (fd.get("slotId") || "").toString();
      var date = (fd.get("date") || "").toString();
      var startT = (fd.get("start") || "").toString();
      var endT = (fd.get("end") || "").toString();
      var start = new Date(date + "T" + startT);
      var end = new Date(date + "T" + endT);
      if (isNaN(start) || isNaN(end)) { alert("Please pick a valid date, start, and end."); return; }
      var res = bookSlot(locId, slotId, start, end);
      if (!res.ok) { alert(res.msg); return; }
      selectedSlotId = null;
      location.hash = "#booking/" + res.booking.id;
      render();
    }
    else if (type === "login") {
      state.currentUser = { id: "u" + Date.now(), name: (fd.get("name") || fd.get("email") || "User").toString(), email: (fd.get("email") || "").toString(), role: (fd.get("role") || "driver").toString() };
      saveState(); location.hash = "#profile"; render();
    }
    else if (type === "register") {
      state.currentUser = { id: "u" + Date.now(), name: (fd.get("name") || "User").toString(), email: (fd.get("email") || "").toString(), role: (fd.get("role") || "driver").toString() };
      saveState(); location.hash = "#profile"; render();
    }
    else if (type === "addLocation") {
      if (!state.currentUser) return;
      var loc = {
        id: "l" + Date.now(),
        name: (fd.get("name") || "New location").toString(),
        address: (fd.get("address") || "").toString(),
        lat: 0, lng: 0,
        ownerId: state.currentUser.id,
        ownerName: state.currentUser.name,
        type: (fd.get("type") || "individual").toString(),
        pricePerHour: Number(fd.get("price") || 0),
        opening: { open: (fd.get("open") || "00:00").toString(), close: (fd.get("close") || "23:59").toString() },
        description: (fd.get("description") || "").toString(),
        vehicleTypes: ["car"],
        slots: []
      };
      state.locations.push(loc); saveState(); render();
    }
    else if (type === "addSlot") {
      var locationId = form.getAttribute("data-location");
      var target = findLocation(locationId);
      if (!target) return;
      var num = (fd.get("number") || ("S" + (target.slots.length + 1))).toString();
      target.slots.push({
        id: locationId + "-s" + (target.slots.length + 1) + "-" + Date.now(),
        number: num,
        pricePerHour: Number(fd.get("price") || target.pricePerHour || 0),
        vehicleType: (fd.get("vehicleType") || "car").toString(),
        isAvailable: true
      });
      saveState(); render();
    }
  }

  app.addEventListener("click", onClick);
  app.addEventListener("submit", onSubmit);
  window.addEventListener("hashchange", render);

  if (!location.hash) location.hash = "#home";
  render();
})();
