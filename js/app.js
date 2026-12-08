/**
 * ============================================================================
 * js/app.js — Core Business Logic & Validation Layer
 * ============================================================================
 * Responsible for:
 *   1. Room CRUD (Create, Read, Update, Delete) with strict validation:
 *      - Prevent duplicate room numbers (case-insensitive).
 *      - Block deletion of Occupied rooms.
 *      - Prevent desyncing an Occupied room that has an active guest.
 *   2. Booking math & date validation:
 *      - Ensure Check-Out date is strictly after Check-In date.
 *      - Compute nights, base tariff, CGST (6%), SGST (6%), and Grand Total (₹).
 *   3. Atomic Check-In & Check-Out synchronization between `hms_bookings`
 *      and `hms_rooms`.
 *   4. Dashboard KPI aggregations and search/filter queries.
 * ============================================================================
 */

(function (window) {
  'use strict';

  const ROOM_TYPES = ['Single', 'Double', 'Deluxe', 'Suite'];
  const ROOM_STATUSES = ['Available', 'Occupied', 'Maintenance'];
  const BOOKING_STATUSES = ['Checked-In', 'Checked-Out'];

  const CGST_RATE = 0.06; // 6% Central GST
  const SGST_RATE = 0.06; // 6% State GST
  const TOTAL_GST_RATE = CGST_RATE + SGST_RATE; // 12% Total GST

  // High-resolution architectural room imagery and category details
  const ROOM_MEDIA = {
    Single: {
      image: '/src/assets/images/room_single_1796726385461.jpg',
      alt: 'Aura Grand Residency Single Room with walnut bed and sunlit work desk',
      capacity: '1 Guest',
      size: '240 sq ft',
      amenities: 'Single Bed · Work Desk · High-Speed Wi-Fi',
    },
    Double: {
      image: '/src/assets/images/room_double_1796726386299.jpg',
      alt: 'Aura Grand Residency Double Room with plush queen bed and reading corner',
      capacity: '2 Guests',
      size: '320 sq ft',
      amenities: 'Queen Bed · Lounge Chair · Smart TV',
    },
    Deluxe: {
      image: '/src/assets/images/room_deluxe_1796726387584.jpg',
      alt: 'Aura Grand Residency Deluxe Room with king bed and floor-to-ceiling garden view',
      capacity: '2–3 Guests',
      size: '420 sq ft',
      amenities: 'King Bed · Garden View · Lounge Seating',
    },
    Suite: {
      image: '/src/assets/images/room_suite_1796726388757.jpg',
      alt: 'Aura Grand Residency Executive Suite with open sitting lounge and panoramic windows',
      capacity: '4 Guests',
      size: '680 sq ft',
      amenities: 'King Suite · Living Lounge · Panoramic View',
    },
  };

  /**
   * Returns visual & descriptive metadata for a room category.
   * @param {string} type
   * @returns {{ image: string, alt: string, capacity: string, size: string, amenities: string }}
   */
  function getRoomMedia(type) {
    return ROOM_MEDIA[type] || ROOM_MEDIA.Deluxe;
  }

  /**
   * Formats a number into Indian Rupee currency string (e.g., ₹12,450).
   * @param {number} amount
   * @returns {string}
   */
  function formatINR(amount) {
    const safeAmount = Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : 0;
    return '₹' + safeAmount.toLocaleString('en-IN');
  }

  /**
   * Formats an ISO date string (YYYY-MM-DD) into a readable hospitality date
   * such as "08 Dec 2026".
   * @param {string} isoDate
   * @returns {string}
   */
  function formatDateDisplay(isoDate) {
    if (!isoDate || typeof isoDate !== 'string') return '—';
    const parts = isoDate.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;

    const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }

  /**
   * Parses YYYY-MM-DD strictly at UTC midnight to avoid daylight-saving or
   * local timezone off-by-one errors when subtracting dates.
   * @param {string} isoDate
   * @returns {number|null} Timestamp in milliseconds or null if invalid
   */
  function parseISODateUTC(isoDate) {
    if (!isoDate || typeof isoDate !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utcMs = Date.UTC(year, month - 1, day);
    const check = new Date(utcMs);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return utcMs;
  }

  /**
   * Computes total nights between checkIn and checkOut dates.
   * Returns 0 or negative if checkOut is on or before checkIn.
   * @param {string} checkIn
   * @param {string} checkOut
   * @returns {number}
   */
  function calculateNights(checkIn, checkOut) {
    const startMs = parseISODateUTC(checkIn);
    const endMs = parseISODateUTC(checkOut);
    if (startMs === null || endMs === null) return 0;
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    return Math.round((endMs - startMs) / MS_PER_DAY);
  }

  /**
   * Computes itemized INR billing including 12% GST (6% CGST + 6% SGST).
   * @param {number} pricePerNight
   * @param {number} nights
   * @returns {Object}
   */
  function calculateBill(pricePerNight, nights) {
    const rate = Math.max(0, Math.round(Number(pricePerNight) || 0));
    const validNights = Math.max(0, Math.round(Number(nights) || 0));
    const baseAmount = rate * validNights;
    const cgst = Math.round(baseAmount * CGST_RATE);
    const sgst = Math.round(baseAmount * SGST_RATE);
    const gstAmount = cgst + sgst;
    const totalAmount = baseAmount + gstAmount;

    return {
      pricePerNight: rate,
      nights: validNights,
      baseAmount,
      cgst,
      sgst,
      gstAmount,
      totalAmount,
    };
  }

  /**
   * Reconstructs the exact GST tax breakdown for any saved booking so invoices
   * remain accurate even if room tariffs are edited later.
   * @param {Object} booking
   * @returns {Object}
   */
  function getInvoiceBreakdown(booking) {
    const rooms = window.HMSStorage.getRooms();
    const matchedRoom = rooms.find(
      (room) => room.id === booking.roomId || room.roomNumber === booking.roomNumber
    );

    const grandTotal = Math.round(Number(booking.totalAmount) || 0);
    const nights = Math.max(1, Number(booking.nights) || 1);

    // Derive pre-tax room tariff from GST-inclusive totalAmount
    const baseAmount = Math.round(grandTotal / (1 + TOTAL_GST_RATE));
    const cgst = Math.round(baseAmount * CGST_RATE);
    // Ensure cgst + sgst + baseAmount matches grandTotal to the exact rupee
    const sgst = grandTotal - baseAmount - cgst;
    const effectiveRatePerNight = Math.round(baseAmount / nights);

    return {
      roomType: matchedRoom ? matchedRoom.type : 'Standard Room',
      pricePerNight: effectiveRatePerNight,
      nights,
      baseAmount,
      cgst,
      sgst,
      gstAmount: cgst + sgst,
      totalAmount: grandTotal,
    };
  }

  /**
   * Natural comparator for room numbers (e.g., "101", "102", "201", "A-12").
   */
  function compareRoomNumbers(a, b) {
    return String(a.roomNumber).localeCompare(String(b.roomNumber), undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  }

  /**
   * Generates a unique ID for a new room.
   * @param {string} roomNumber
   * @returns {string}
   */
  function generateRoomId(roomNumber) {
    const clean = String(roomNumber).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return `RM-${clean}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  /**
   * Generates a human-friendly sequential invoice/booking ID (e.g., INV-2026-1005).
   * @param {Array<Object>} bookings
   * @returns {string}
   */
  function generateBookingId(bookings) {
    const year = new Date().getFullYear();
    let maxSeq = 1000;
    bookings.forEach((b) => {
      const match = /-(\d+)$/.exec(String(b.id || ''));
      if (match) {
        const seq = Number(match[1]);
        if (seq > maxSeq) maxSeq = seq;
      }
    });
    return `INV-${year}-${maxSeq + 1}`;
  }

  /* ==========================================================================
   * ROOM CRUD OPERATIONS
   * ========================================================================== */

  /**
   * Retrieves rooms optionally filtered by type and/or status, sorted naturally.
   * @param {{ type?: string, status?: string }} [filters]
   * @returns {Array<Object>}
   */
  function getRooms(filters = {}) {
    const rooms = window.HMSStorage.getRooms();
    return rooms
      .filter((room) => {
        if (filters.type && filters.type !== 'All' && room.type !== filters.type) {
          return false;
        }
        if (filters.status && filters.status !== 'All' && room.status !== filters.status) {
          return false;
        }
        return true;
      })
      .sort(compareRoomNumbers);
  }

  /**
   * Returns only rooms with status === "Available" for the New Booking dropdown.
   * @returns {Array<Object>}
   */
  function getAvailableRooms() {
    return getRooms({ status: 'Available' });
  }

  /**
   * Finds a single room by ID.
   * @param {string} roomId
   * @returns {Object|null}
   */
  function getRoomById(roomId) {
    return window.HMSStorage.getRooms().find((room) => room.id === roomId) || null;
  }

  /**
   * Returns the active Checked-In booking for a given room, if any.
   * @param {string} roomId
   * @returns {Object|null}
   */
  function getActiveBookingForRoom(roomId) {
    return (
      window.HMSStorage.getBookings().find(
        (b) => b.roomId === roomId && b.status === 'Checked-In'
      ) || null
    );
  }

  /**
   * Adds a new room after checking for duplicate room numbers and valid values.
   * @param {{ roomNumber: string, type: string, pricePerNight: number|string, status: string }} input
   * @returns {{ ok: boolean, room?: Object, error?: string }}
   */
  function addRoom(input) {
    const roomNumber = String(input.roomNumber || '').trim();
    const type = String(input.type || '').trim();
    const pricePerNight = Number(input.pricePerNight);
    const status = String(input.status || 'Available').trim();

    if (!roomNumber) {
      return { ok: false, error: 'Room number is required.' };
    }
    if (!ROOM_TYPES.includes(type)) {
      return { ok: false, error: 'Please select a valid room type.' };
    }
    if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
      return { ok: false, error: 'Price per night must be a positive INR amount.' };
    }
    if (!ROOM_STATUSES.includes(status)) {
      return { ok: false, error: 'Please select a valid room status.' };
    }

    const rooms = window.HMSStorage.getRooms();
    const duplicate = rooms.some(
      (r) => r.roomNumber.trim().toLowerCase() === roomNumber.toLowerCase()
    );
    if (duplicate) {
      return {
        ok: false,
        error: `Room ${roomNumber} already exists. Please use a unique room number.`,
      };
    }

    const newRoom = {
      id: generateRoomId(roomNumber),
      roomNumber,
      type,
      pricePerNight: Math.round(pricePerNight),
      status,
    };

    rooms.push(newRoom);
    window.HMSStorage.saveRooms(rooms);
    return { ok: true, room: newRoom };
  }

  /**
   * Updates an existing room while enforcing unique room numbers and active-guest integrity.
   * @param {string} roomId
   * @param {{ roomNumber: string, type: string, pricePerNight: number|string, status: string }} input
   * @returns {{ ok: boolean, room?: Object, error?: string }}
   */
  function updateRoom(roomId, input) {
    const rooms = window.HMSStorage.getRooms();
    const index = rooms.findIndex((r) => r.id === roomId);
    if (index === -1) {
      return { ok: false, error: 'Room record could not be found.' };
    }

    const existing = rooms[index];
    const roomNumber = String(input.roomNumber || '').trim();
    const type = String(input.type || '').trim();
    const pricePerNight = Number(input.pricePerNight);
    const status = String(input.status || existing.status).trim();

    if (!roomNumber) {
      return { ok: false, error: 'Room number is required.' };
    }
    if (!ROOM_TYPES.includes(type)) {
      return { ok: false, error: 'Please select a valid room type.' };
    }
    if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
      return { ok: false, error: 'Price per night must be a positive INR amount.' };
    }
    if (!ROOM_STATUSES.includes(status)) {
      return { ok: false, error: 'Please select a valid room status.' };
    }

    // Prevent duplicate room number across all OTHER rooms
    const duplicate = rooms.some(
      (r) =>
        r.id !== roomId &&
        r.roomNumber.trim().toLowerCase() === roomNumber.toLowerCase()
    );
    if (duplicate) {
      return {
        ok: false,
        error: `Room ${roomNumber} already exists. Please choose another number.`,
      };
    }

    // Keep room-booking sync intact if an active guest is checked into this room
    const activeBooking = getActiveBookingForRoom(roomId);
    if (activeBooking && status !== 'Occupied') {
      return {
        ok: false,
        error: `Room ${existing.roomNumber} has an active guest (${activeBooking.guestName}). Check them out from Bookings to mark this room ${status}.`,
      };
    }

    const updatedRoom = {
      ...existing,
      roomNumber,
      type,
      pricePerNight: Math.round(pricePerNight),
      status,
    };

    rooms[index] = updatedRoom;
    window.HMSStorage.saveRooms(rooms);

    // Sync roomNumber change on active booking if room was renamed
    if (existing.roomNumber !== roomNumber) {
      const bookings = window.HMSStorage.getBookings();
      let changed = false;
      bookings.forEach((b) => {
        if (b.roomId === roomId && b.status === 'Checked-In') {
          b.roomNumber = roomNumber;
          changed = true;
        }
      });
      if (changed) {
        window.HMSStorage.saveBookings(bookings);
      }
    }

    return { ok: true, room: updatedRoom };
  }

  /**
   * Deletes a room. Per specification, blocks deletion if room status is "Occupied".
   * @param {string} roomId
   * @returns {{ ok: boolean, room?: Object, error?: string }}
   */
  function deleteRoom(roomId) {
    const rooms = window.HMSStorage.getRooms();
    const target = rooms.find((r) => r.id === roomId);
    if (!target) {
      return { ok: false, error: 'Room not found.' };
    }

    if (target.status === 'Occupied') {
      return {
        ok: false,
        error: `Room ${target.roomNumber} is currently Occupied and cannot be deleted. Check out the guest first.`,
      };
    }

    const updated = rooms.filter((r) => r.id !== roomId);
    window.HMSStorage.saveRooms(updated);
    return { ok: true, room: target };
  }

  /* ==========================================================================
   * BOOKING, CHECK-IN & CHECK-OUT OPERATIONS
   * ========================================================================== */

  /**
   * Retrieves bookings filtered by search term (Guest Name or Room Number) and status.
   * @param {{ search?: string, status?: string }} [filters]
   * @returns {Array<Object>}
   */
  function getBookings(filters = {}) {
    const bookings = window.HMSStorage.getBookings();
    const query = String(filters.search || '').trim().toLowerCase();
    const statusFilter = filters.status || 'All';

    return bookings.filter((b) => {
      if (statusFilter !== 'All' && b.status !== statusFilter) {
        return false;
      }
      if (query) {
        const guestMatch = String(b.guestName || '').toLowerCase().includes(query);
        const roomMatch = String(b.roomNumber || '').toLowerCase().includes(query);
        const idMatch = String(b.id || '').toLowerCase().includes(query);
        if (!guestMatch && !roomMatch && !idMatch) {
          return false;
        }
      }
      return true;
    });
  }

  /**
   * Finds a single booking by ID.
   * @param {string} bookingId
   * @returns {Object|null}
   */
  function getBookingById(bookingId) {
    return window.HMSStorage.getBookings().find((b) => b.id === bookingId) || null;
  }

  /**
   * Creates a new Checked-In booking and atomically updates the selected room
   * status from "Available" to "Occupied".
   * @param {{ roomId: string, guestName: string, phone: string, idProof: string, checkIn: string, checkOut: string }} input
   * @returns {{ ok: boolean, booking?: Object, room?: Object, error?: string }}
   */
  function createBooking(input) {
    const roomId = String(input.roomId || '').trim();
    const guestName = String(input.guestName || '').trim();
    const phone = String(input.phone || '').trim();
    const idProof = String(input.idProof || '').trim();
    const checkIn = String(input.checkIn || '').trim();
    const checkOut = String(input.checkOut || '').trim();

    if (!roomId) {
      return { ok: false, error: 'Please select an available room.' };
    }
    if (guestName.length < 2) {
      return { ok: false, error: 'Please enter the guest full name.' };
    }
    if (!phone || phone.replace(/\D/g, '').length < 7) {
      return { ok: false, error: 'Please enter a valid contact phone number.' };
    }
    if (idProof.length < 4) {
      return {
        ok: false,
        error: 'Please enter a valid Government ID Proof (e.g., Aadhaar, Passport, or PAN).',
      };
    }
    if (!checkIn || !checkOut) {
      return { ok: false, error: 'Both Check-In and Check-Out dates are required.' };
    }

    const nights = calculateNights(checkIn, checkOut);
    if (nights <= 0) {
      return {
        ok: false,
        error: 'Check-Out date must be strictly after the Check-In date (minimum 1 night).',
      };
    }

    const rooms = window.HMSStorage.getRooms();
    const roomIndex = rooms.findIndex((r) => r.id === roomId);
    if (roomIndex === -1) {
      return { ok: false, error: 'Selected room no longer exists.' };
    }

    const room = rooms[roomIndex];
    if (room.status !== 'Available') {
      return {
        ok: false,
        error: `Room ${room.roomNumber} is no longer Available (current status: ${room.status}).`,
      };
    }

    const bill = calculateBill(room.pricePerNight, nights);
    const bookings = window.HMSStorage.getBookings();

    // Schema: { id, roomId, roomNumber, guestName, phone, idProof, checkIn, checkOut, nights, totalAmount, status }
    const newBooking = {
      id: generateBookingId(bookings),
      roomId: room.id,
      roomNumber: room.roomNumber,
      guestName,
      phone,
      idProof,
      checkIn,
      checkOut,
      nights: bill.nights,
      totalAmount: bill.totalAmount,
      status: 'Checked-In',
    };

    // Atomic state update across both localStorage keys
    rooms[roomIndex] = { ...room, status: 'Occupied' };
    bookings.unshift(newBooking);

    window.HMSStorage.saveRooms(rooms);
    window.HMSStorage.saveBookings(bookings);

    return { ok: true, booking: newBooking, room: rooms[roomIndex] };
  }

  /**
   * Processes one-click guest Check-Out:
   *   1. Sets booking status to "Checked-Out" in `hms_bookings`.
   *   2. Sets corresponding room status back to "Available" in `hms_rooms`.
   * @param {string} bookingId
   * @returns {{ ok: boolean, booking?: Object, room?: Object, error?: string }}
   */
  function checkOutBooking(bookingId) {
    const bookings = window.HMSStorage.getBookings();
    const bookingIndex = bookings.findIndex((b) => b.id === bookingId);
    if (bookingIndex === -1) {
      return { ok: false, error: 'Booking record not found.' };
    }

    const booking = bookings[bookingIndex];
    if (booking.status === 'Checked-Out') {
      return { ok: false, error: 'This guest has already checked out.' };
    }

    // 1. Update booking status
    const updatedBooking = { ...booking, status: 'Checked-Out' };
    bookings[bookingIndex] = updatedBooking;

    // 2. Restore room availability
    const rooms = window.HMSStorage.getRooms();
    const roomIndex = rooms.findIndex(
      (r) => r.id === booking.roomId || r.roomNumber === booking.roomNumber
    );
    let updatedRoom = null;
    if (roomIndex !== -1) {
      rooms[roomIndex] = { ...rooms[roomIndex], status: 'Available' };
      updatedRoom = rooms[roomIndex];
      window.HMSStorage.saveRooms(rooms);
    }

    window.HMSStorage.saveBookings(bookings);
    return { ok: true, booking: updatedBooking, room: updatedRoom };
  }

  /* ==========================================================================
   * DASHBOARD KPI AGGREGATIONS
   * ========================================================================== */

  /**
   * Computes live operational metrics for the Dashboard KPI cards and widgets.
   * @returns {Object}
   */
  function getDashboardStats() {
    const rooms = window.HMSStorage.getRooms();
    const bookings = window.HMSStorage.getBookings();

    const totalRooms = rooms.length;
    const availableRooms = rooms.filter((r) => r.status === 'Available').length;
    const occupiedRooms = rooms.filter((r) => r.status === 'Occupied').length;
    const maintenanceRooms = rooms.filter((r) => r.status === 'Maintenance').length;

    const occupancyRate =
      totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

    const activeBookings = bookings.filter((b) => b.status === 'Checked-In');
    const checkedOutBookings = bookings.filter((b) => b.status === 'Checked-Out');

    const activeGuests = activeBookings.length;
    const totalRevenue = bookings.reduce(
      (sum, b) => sum + (Number(b.totalAmount) || 0),
      0
    );
    const settledRevenue = checkedOutBookings.reduce(
      (sum, b) => sum + (Number(b.totalAmount) || 0),
      0
    );

    // Room inventory breakdown per room category
    const byType = ROOM_TYPES.map((type) => {
      const subset = rooms.filter((r) => r.type === type);
      const total = subset.length;
      const available = subset.filter((r) => r.status === 'Available').length;
      const occupied = subset.filter((r) => r.status === 'Occupied').length;
      const maintenance = subset.filter((r) => r.status === 'Maintenance').length;
      return { type, total, available, occupied, maintenance };
    });

    // Most recent 5 check-ins for quick dashboard ledger
    const recentCheckIns = bookings.slice(0, 5);

    return {
      totalRooms,
      availableRooms,
      occupiedRooms,
      maintenanceRooms,
      occupancyRate,
      activeGuests,
      totalRevenue,
      settledRevenue,
      totalBookingsCount: bookings.length,
      byType,
      recentCheckIns,
    };
  }

  // Expose public Business Logic API on window
  window.HMSApp = {
    ROOM_TYPES,
    ROOM_STATUSES,
    BOOKING_STATUSES,
    ROOM_MEDIA,
    CGST_RATE,
    SGST_RATE,
    TOTAL_GST_RATE,
    getRoomMedia,
    formatINR,
    formatDateDisplay,
    calculateNights,
    calculateBill,
    getInvoiceBreakdown,
    getRooms,
    getAvailableRooms,
    getRoomById,
    getActiveBookingForRoom,
    addRoom,
    updateRoom,
    deleteRoom,
    getBookings,
    getBookingById,
    createBooking,
    checkOutBooking,
    getDashboardStats,
  };
})(window);
