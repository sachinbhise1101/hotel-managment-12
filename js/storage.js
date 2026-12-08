/**
 * ============================================================================
 * js/storage.js — Data Persistence Layer (localStorage)
 * ============================================================================
 * Responsible for:
 *   1. Safe read/write helpers using JSON.parse() and JSON.stringify().
 *   2. Managing the two required localStorage keys: "hms_rooms" and "hms_bookings".
 *   3. Pre-populating 10 realistic sample rooms & sample bookings on first launch.
 *   4. Resetting demo data cleanly back to defaults.
 *   5. Exporting all hotel data as a downloadable JSON backup file.
 * ============================================================================
 */

(function (window) {
  'use strict';

  // Exact localStorage keys required by the specification
  const STORAGE_KEYS = {
    ROOMS: 'hms_rooms',
    BOOKINGS: 'hms_bookings',
  };

  // Hotel identity metadata used on invoices and JSON exports
  const HOTEL_INFO = {
    name: 'Aura Grand Residency',
    tagline: 'Boutique Hospitality & Executive Suites',
    address: '42 Marine Promenade, Shivaji Nagar, Pune, Maharashtra 411005',
    phone: '+91 20 6742 8900',
    email: 'reservations@auragrand.in',
    gstin: '27AABCA8942K1Z5',
    gstRate: 0.12, // Standard 12% GST (6% CGST + 6% SGST)
  };

  /**
   * Helper: Formats a Date object offset by `offsetDays` from today as YYYY-MM-DD.
   * Ensures seed bookings always have fresh, realistic dates relative to the demo day.
   * @param {number} offsetDays
   * @returns {string}
   */
  function getRelativeDate(offsetDays) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + offsetDays);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Generates the initial 10 sample rooms across Single, Double, Deluxe, and Suite
   * with realistic INR (₹) tariffs.
   * Schema: { id, roomNumber, type, pricePerNight, status }
   * @returns {Array<Object>}
   */
  function createSeedRooms() {
    return [
      {
        id: 'RM-101',
        roomNumber: '101',
        type: 'Single',
        pricePerNight: 2200,
        status: 'Available',
      },
      {
        id: 'RM-102',
        roomNumber: '102',
        type: 'Single',
        pricePerNight: 2400,
        status: 'Occupied',
      },
      {
        id: 'RM-103',
        roomNumber: '103',
        type: 'Double',
        pricePerNight: 3500,
        status: 'Available',
      },
      {
        id: 'RM-104',
        roomNumber: '104',
        type: 'Double',
        pricePerNight: 3800,
        status: 'Available',
      },
      {
        id: 'RM-201',
        roomNumber: '201',
        type: 'Double',
        pricePerNight: 3600,
        status: 'Maintenance',
      },
      {
        id: 'RM-202',
        roomNumber: '202',
        type: 'Deluxe',
        pricePerNight: 5200,
        status: 'Occupied',
      },
      {
        id: 'RM-203',
        roomNumber: '203',
        type: 'Deluxe',
        pricePerNight: 5500,
        status: 'Available',
      },
      {
        id: 'RM-204',
        roomNumber: '204',
        type: 'Deluxe',
        pricePerNight: 5800,
        status: 'Available',
      },
      {
        id: 'RM-301',
        roomNumber: '301',
        type: 'Suite',
        pricePerNight: 8500,
        status: 'Available',
      },
      {
        id: 'RM-302',
        roomNumber: '302',
        type: 'Suite',
        pricePerNight: 9500,
        status: 'Occupied',
      },
    ];
  }

  /**
   * Generates initial sample bookings synchronized with the Occupied seed rooms,
   * plus completed Checked-Out stays so Revenue KPIs and Invoice printing are
   * immediately demonstrable on first launch.
   * Schema: { id, roomId, roomNumber, guestName, phone, idProof, checkIn, checkOut, nights, totalAmount, status }
   * @returns {Array<Object>}
   */
  function createSeedBookings() {
    // Helper to compute GST-inclusive grand total: base * (1 + 12% GST)
    const withGst = (rate, nights) => Math.round(rate * nights * (1 + HOTEL_INFO.gstRate));

    return [
      {
        id: 'INV-2026-1004',
        roomId: 'RM-302',
        roomNumber: '302',
        guestName: 'Aarav Deshmukh',
        phone: '+91 98230 44120',
        idProof: 'Aadhaar - 4821 9034 1128',
        checkIn: getRelativeDate(-1),
        checkOut: getRelativeDate(2),
        nights: 3,
        totalAmount: withGst(9500, 3), // ₹28,500 + 12% GST = ₹31,920
        status: 'Checked-In',
      },
      {
        id: 'INV-2026-1003',
        roomId: 'RM-202',
        roomNumber: '202',
        guestName: 'Meera Kulkarni',
        phone: '+91 97654 21890',
        idProof: 'Passport - Z4918204',
        checkIn: getRelativeDate(-2),
        checkOut: getRelativeDate(1),
        nights: 3,
        totalAmount: withGst(5200, 3), // ₹15,600 + 12% GST = ₹17,472
        status: 'Checked-In',
      },
      {
        id: 'INV-2026-1002',
        roomId: 'RM-102',
        roomNumber: '102',
        guestName: 'Rohan Sharma',
        phone: '+91 98111 73905',
        idProof: 'PAN - BTYPS4492K',
        checkIn: getRelativeDate(0),
        checkOut: getRelativeDate(2),
        nights: 2,
        totalAmount: withGst(2400, 2), // ₹4,800 + 12% GST = ₹5,376
        status: 'Checked-In',
      },
      {
        id: 'INV-2026-1001',
        roomId: 'RM-203',
        roomNumber: '203',
        guestName: 'Priya Nair',
        phone: '+91 99004 51287',
        idProof: 'Driving License - MH12 2019004812',
        checkIn: getRelativeDate(-5),
        checkOut: getRelativeDate(-3),
        nights: 2,
        totalAmount: withGst(5500, 2), // ₹11,000 + 12% GST = ₹12,320
        status: 'Checked-Out',
      },
      {
        id: 'INV-2026-1000',
        roomId: 'RM-301',
        roomNumber: '301',
        guestName: 'Vikramaditya Joshi',
        phone: '+91 98450 66219',
        idProof: 'Aadhaar - 7391 2208 6543',
        checkIn: getRelativeDate(-8),
        checkOut: getRelativeDate(-6),
        nights: 2,
        totalAmount: withGst(8500, 2), // ₹17,000 + 12% GST = ₹19,040
        status: 'Checked-Out',
      },
    ];
  }

  /**
   * Safely reads and parses JSON data from localStorage.
   * @param {string} key
   * @param {*} fallback
   * @returns {*}
   */
  function readJSON(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) {
        return fallback;
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (error) {
      console.error(`[HMSStorage] Failed to parse "${key}" from localStorage:`, error);
      return fallback;
    }
  }

  /**
   * Safely serializes and writes data to localStorage.
   * @param {string} key
   * @param {*} data
   * @returns {boolean}
   */
  function writeJSON(key, data) {
    try {
      window.localStorage.setItem(key, JSON.stringify(data));
      return true;
    } catch (error) {
      console.error(`[HMSStorage] Failed to write "${key}" to localStorage:`, error);
      return false;
    }
  }

  /**
   * Initializes localStorage on first launch.
   * Per spec: when `hms_rooms` is null, seed 10 sample rooms (and matching bookings).
   */
  function initStorage() {
    const existingRooms = window.localStorage.getItem(STORAGE_KEYS.ROOMS);
    if (existingRooms === null) {
      writeJSON(STORAGE_KEYS.ROOMS, createSeedRooms());
      writeJSON(STORAGE_KEYS.BOOKINGS, createSeedBookings());
      return true;
    }

    // Ensure hms_bookings always exists as an array even if manually cleared
    if (window.localStorage.getItem(STORAGE_KEYS.BOOKINGS) === null) {
      writeJSON(STORAGE_KEYS.BOOKINGS, []);
    }
    return false;
  }

  /**
   * Returns all rooms stored in `hms_rooms`.
   * @returns {Array<Object>}
   */
  function getRooms() {
    return readJSON(STORAGE_KEYS.ROOMS, []);
  }

  /**
   * Persists the updated rooms array into `hms_rooms`.
   * @param {Array<Object>} rooms
   */
  function saveRooms(rooms) {
    return writeJSON(STORAGE_KEYS.ROOMS, rooms);
  }

  /**
   * Returns all bookings stored in `hms_bookings`.
   * @returns {Array<Object>}
   */
  function getBookings() {
    return readJSON(STORAGE_KEYS.BOOKINGS, []);
  }

  /**
   * Persists the updated bookings array into `hms_bookings`.
   * @param {Array<Object>} bookings
   */
  function saveBookings(bookings) {
    return writeJSON(STORAGE_KEYS.BOOKINGS, bookings);
  }

  /**
   * Resets both `hms_rooms` and `hms_bookings` back to the initial demo dataset.
   * @returns {{ rooms: Array<Object>, bookings: Array<Object> }}
   */
  function resetDemoData() {
    const rooms = createSeedRooms();
    const bookings = createSeedBookings();
    saveRooms(rooms);
    saveBookings(bookings);
    return { rooms, bookings };
  }

  /**
   * Exports all hotel rooms and bookings as a formatted JSON file download.
   * @returns {string} The generated filename
   */
  function exportDataAsJSON() {
    const payload = {
      exportedAt: new Date().toISOString(),
      hotel: HOTEL_INFO.name,
      schemaVersion: '1.0',
      summary: {
        totalRooms: getRooms().length,
        totalBookings: getBookings().length,
      },
      hms_rooms: getRooms(),
      hms_bookings: getBookings(),
    };

    const jsonString = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const today = getRelativeDate(0);
    const fileName = `aura-grand-residency-backup-${today}.json`;

    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Clean up object URL after download trigger
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return fileName;
  }

  // Expose public Storage API cleanly on window
  window.HMSStorage = {
    STORAGE_KEYS,
    HOTEL_INFO,
    getRelativeDate,
    initStorage,
    getRooms,
    saveRooms,
    getBookings,
    saveBookings,
    resetDemoData,
    exportDataAsJSON,
  };
})(window);
