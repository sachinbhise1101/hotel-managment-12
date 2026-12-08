/**
 * ============================================================================
 * js/ui.js — DOM Rendering & Interactive Event Controller
 * ============================================================================
 * Responsible for:
 *   1. Initializing storage and hydrating all views on DOMContentLoaded.
 *   2. Instant client-side tab routing across Dashboard, Rooms, New Booking,
 *      and Bookings & History without page reloads.
 *   3. Rendering KPI cards, Room Cards/Table views, Available Room dropdown,
 *      Live GST Bill Calculator, Bookings ledger, and Printable GST Invoice.
 *   4. Managing modals (Add/Edit Room, Invoice, Confirmation) and toasts.
 * ============================================================================
 */

(function (window, document) {
  'use strict';

  // Transient UI state (non-persisted view controls & active filters)
  const uiState = {
    activeTab: 'dashboard',
    roomViewMode: 'cards', // 'cards' | 'table'
    roomTypeFilter: 'All',
    roomStatusFilter: 'All',
    bookingSearch: '',
    bookingStatusFilter: 'All',
    pendingConfirmAction: null,
  };

  // Tab metadata for Top Bar breadcrumb & contextual primary CTA
  const TAB_META = {
    dashboard: { title: 'Dashboard', ctaLabel: 'New Booking', ctaAction: 'go-booking' },
    rooms: { title: 'Rooms', ctaLabel: 'Add Room', ctaAction: 'add-room' },
    booking: { title: 'New Booking', ctaLabel: null, ctaAction: null },
    bookings: { title: 'Bookings & History', ctaLabel: 'New Booking', ctaAction: 'go-booking' },
  };

  /**
   * Escapes special HTML characters to safely render user-supplied strings.
   * @param {*} value
   * @returns {string}
   */
  function escapeHTML(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Returns a color-coded semantic status badge HTML string with explicit text.
   * Green = Available, Red = Occupied, Yellow = Maintenance.
   * @param {string} status
   * @returns {string}
   */
  function renderStatusBadge(status) {
    const classMap = {
      Available: 'badge-available',
      Occupied: 'badge-occupied',
      Maintenance: 'badge-maintenance',
      'Checked-In': 'badge-checked-in',
      'Checked-Out': 'badge-checked-out',
    };
    const badgeClass = classMap[status] || 'badge-checked-out';
    return `<span class="status-badge ${badgeClass}">${escapeHTML(status)}</span>`;
  }

  /**
   * Renders a resilient room photo container with descriptive alt text,
   * referrerPolicy="no-referrer", and an automatic fallback state.
   * @param {string} roomType
   * @param {string} roomNumber
   * @param {{ badgeHTML?: string, extraClass?: string }} [options]
   * @returns {string}
   */
  function renderRoomMediaHTML(roomType, roomNumber, options = {}) {
    const media = window.HMSApp.getRoomMedia(roomType);
    const extraClass = options.extraClass ? ` ${options.extraClass}` : '';
    const badgeBlock = options.badgeHTML
      ? `<div class="room-media-scrim" aria-hidden="true"></div><div class="room-media-badge">${options.badgeHTML}</div>`
      : '';

    return `
      <div class="room-media-box${extraClass}">
        <img
          src="${escapeHTML(media.image)}"
          alt="${escapeHTML(media.alt)}"
          class="room-photo"
          loading="lazy"
          referrerpolicy="no-referrer"
          onerror="this.parentElement.classList.add('is-fallback')"
        />
        ${badgeBlock}
        <div class="room-photo-fallback" aria-hidden="true">
          <span>Room ${escapeHTML(roomNumber)}</span>
          <span style="font-weight:400; color:var(--text-muted);">${escapeHTML(roomType)}</span>
        </div>
      </div>`;
  }

  /**
   * Returns a friendly time-of-day greeting for front-desk staff.
   * @returns {string}
   */
  function getTimeGreeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning — Aura Grand Residency';
    if (hour < 17) return 'Good afternoon — Aura Grand Residency';
    return 'Good evening — Aura Grand Residency';
  }

  /* ==========================================================================
   * TOAST NOTIFICATIONS & MODAL UTILITIES
   * ========================================================================== */

  /**
   * Displays a non-blocking toast notification at the bottom-right corner.
   * @param {string} message
   * @param {'info'|'success'|'error'} [variant]
   */
  function showToast(message, variant = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${variant === 'success' ? 'toast-success' : variant === 'error' ? 'toast-error' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, 3400);
  }

  function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.hidden = true;
    // Restore body scroll only if no other modal remains open
    const anyOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(
      (el) => !el.hidden
    );
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function openConfirmDialog({ title, message, confirmLabel, onConfirm }) {
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-message').textContent = message;
    document.getElementById('confirm-modal-action-btn').textContent = confirmLabel || 'Confirm';
    uiState.pendingConfirmAction = onConfirm;
    openModal('confirm-modal');
  }

  /* ==========================================================================
   * MOBILE SIDEBAR & TAB NAVIGATION
   * ========================================================================== */

  function setSidebarOpen(isOpen) {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    sidebar.classList.toggle('is-open', isOpen);
    backdrop.classList.toggle('is-open', isOpen);
  }

  /**
   * Switches the visible SPA module tab instantly without page reloads.
   * @param {'dashboard'|'rooms'|'booking'|'bookings'} tabName
   * @param {{ preselectRoomId?: string }} [options]
   */
  function switchTab(tabName, options = {}) {
    if (!TAB_META[tabName]) return;
    uiState.activeTab = tabName;

    // Update sidebar & mobile bottom tab bar active states
    document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });

    document.querySelectorAll('.mobile-tab-btn[data-tab]').forEach((btn) => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', isMatch);
      if (isMatch) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    // Show target view section and hide others
    document.querySelectorAll('.view-section').forEach((section) => {
      const isTarget = section.id === `view-${tabName}`;
      section.hidden = !isTarget;
      section.classList.toggle('is-active', isTarget);
    });

    // Update Top Bar breadcrumb title and contextual CTA button
    const meta = TAB_META[tabName];
    document.getElementById('topbar-title').textContent = meta.title;

    const primaryBtn = document.getElementById('topbar-primary-btn');
    if (meta.ctaLabel) {
      primaryBtn.hidden = false;
      primaryBtn.textContent = meta.ctaLabel;
      primaryBtn.dataset.ctaAction = meta.ctaAction;
    } else {
      primaryBtn.hidden = true;
    }

    // Close mobile sidebar drawer and return to top of the switched tab
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });

    // Re-render the active view with fresh localStorage state
    if (tabName === 'dashboard') renderDashboard();
    if (tabName === 'rooms') renderRooms();
    if (tabName === 'booking') renderBookingForm(options.preselectRoomId);
    if (tabName === 'bookings') renderBookings();
  }

  /* ==========================================================================
   * RENDERER 1: DASHBOARD KPIS, RECENT CHECK-INS & TYPE BREAKDOWN
   * ========================================================================== */

  function renderDashboard() {
    const stats = window.HMSApp.getDashboardStats();

    // Friendly time-of-day greeting, date stamp, and plain-English live summary
    const todayLabel = document.getElementById('dashboard-date-label');
    if (todayLabel) {
      todayLabel.textContent = new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }

    const greetingEl = document.getElementById('dashboard-greeting');
    if (greetingEl) {
      greetingEl.textContent = getTimeGreeting();
    }

    const summaryEl = document.getElementById('dashboard-live-summary');
    if (summaryEl) {
      summaryEl.textContent = `${stats.availableRooms} ${stats.availableRooms === 1 ? 'room' : 'rooms'} ready for check-in · ${stats.activeGuests} active ${stats.activeGuests === 1 ? 'guest' : 'guests'} staying today · ${stats.occupancyRate}% occupancy`;
    }

    // Update live KPI cards
    document.getElementById('kpi-total-rooms').textContent = String(stats.totalRooms);
    document.getElementById('kpi-maintenance-note').textContent =
      `${stats.maintenanceRooms} in maintenance`;
    document.getElementById('kpi-available-rooms').textContent = String(stats.availableRooms);
    document.getElementById('kpi-occupied-rooms').textContent = String(stats.occupiedRooms);
    document.getElementById('kpi-occupancy-rate').textContent = `${stats.occupancyRate}% occupancy`;
    document.getElementById('kpi-active-guests').textContent = String(stats.activeGuests);
    document.getElementById('kpi-total-revenue').textContent = window.HMSApp.formatINR(
      stats.totalRevenue
    );
    document.getElementById('kpi-settled-note').textContent =
      `${window.HMSApp.formatINR(stats.settledRevenue)} settled`;

    // Sync subtle sidebar counts
    document.getElementById('nav-available-count').textContent = String(stats.availableRooms);
    document.getElementById('nav-active-guests-count').textContent = String(stats.activeGuests);

    // Render Ready for Check-In Visual Room Showcase (up to 4 diverse available rooms)
    const featuredGrid = document.getElementById('dashboard-available-rooms');
    if (featuredGrid) {
      const availableRooms = window.HMSApp.getAvailableRooms();
      if (availableRooms.length === 0) {
        featuredGrid.innerHTML = `
          <div style="grid-column: 1 / -1; text-align: center; padding: 24px 12px; color: var(--text-muted);">
            All rooms are currently occupied or in maintenance. Check out a guest or add a room to accept new bookings.
          </div>`;
      } else {
        // Pick one available room per category first so guests/staff see all room styles cleanly
        const featured = [];
        const usedIds = new Set();
        window.HMSApp.ROOM_TYPES.forEach((type) => {
          const match = availableRooms.find((r) => r.type === type && !usedIds.has(r.id));
          if (match) {
            featured.push(match);
            usedIds.add(match.id);
          }
        });
        availableRooms.forEach((r) => {
          if (featured.length < 4 && !usedIds.has(r.id)) {
            featured.push(r);
            usedIds.add(r.id);
          }
        });

        featuredGrid.innerHTML = featured
          .slice(0, 4)
          .map((room) => {
            const media = window.HMSApp.getRoomMedia(room.type);
            return `
              <article class="featured-room-card">
                ${renderRoomMediaHTML(room.type, room.roomNumber, {
                  badgeHTML: renderStatusBadge(room.status),
                })}
                <div class="featured-room-body">
                  <div class="featured-room-head">
                    <span class="featured-room-num tabular-nums">Room ${escapeHTML(room.roomNumber)}</span>
                    <span class="featured-room-type">${escapeHTML(room.type)} · ${escapeHTML(media.capacity)}</span>
                  </div>
                  <div class="featured-room-amenities">${escapeHTML(media.amenities)}</div>
                  <div class="featured-room-foot">
                    <div class="featured-room-price">
                      ${escapeHTML(window.HMSApp.formatINR(room.pricePerNight))} <span>/ night</span>
                    </div>
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      data-action="quick-book"
                      data-id="${escapeHTML(room.id)}"
                    >
                      Check In
                    </button>
                  </div>
                </div>
              </article>`;
          })
          .join('');
      }
    }

    // Render Recent Check-Ins table
    const recentTbody = document.getElementById('dashboard-recent-tbody');
    if (stats.recentCheckIns.length === 0) {
      recentTbody.innerHTML = `
        <tr>
          <td colspan="6" style="text-align:center; padding: 32px; color: var(--text-muted);">
            No bookings recorded yet. Use New Booking to check in your first guest.
          </td>
        </tr>`;
    } else {
      recentTbody.innerHTML = stats.recentCheckIns
        .map((booking) => {
          const actionBtn =
            booking.status === 'Checked-In'
              ? `<button type="button" class="btn btn-primary btn-sm" data-action="checkout-booking" data-id="${escapeHTML(booking.id)}">Check-Out</button>`
              : `<button type="button" class="btn btn-secondary btn-sm" data-action="view-invoice" data-id="${escapeHTML(booking.id)}">Invoice</button>`;

          return `
            <tr>
              <td class="cell-mobile-header" data-label="Guest">
                <div>
                  <span class="cell-primary">${escapeHTML(booking.guestName)}</span>
                  <span class="cell-secondary">${escapeHTML(booking.phone)}</span>
                </div>
              </td>
              <td class="tabular-nums" data-label="Room">Room ${escapeHTML(booking.roomNumber)}</td>
              <td class="tabular-nums" data-label="Stay Dates">
                <span>
                  ${escapeHTML(window.HMSApp.formatDateDisplay(booking.checkIn))}
                  <span class="cell-secondary">to ${escapeHTML(window.HMSApp.formatDateDisplay(booking.checkOut))} (${booking.nights}N)</span>
                </span>
              </td>
              <td class="text-right tabular-nums" data-label="Total (₹)">${escapeHTML(window.HMSApp.formatINR(booking.totalAmount))}</td>
              <td data-label="Status">${renderStatusBadge(booking.status)}</td>
              <td class="text-right cell-mobile-actions" data-label="Action">
                <div class="row-actions">${actionBtn}</div>
              </td>
            </tr>`;
        })
        .join('');
    }

    // Render Inventory by Room Type breakdown
    const breakdownEl = document.getElementById('dashboard-type-breakdown');
    breakdownEl.innerHTML = stats.byType
      .map((item) => {
        const occupiedPct = item.total > 0 ? Math.round((item.occupied / item.total) * 100) : 0;
        return `
          <div class="type-row">
            <div class="type-row-head">
              <span class="type-row-name">${escapeHTML(item.type)}</span>
              <span class="type-row-stats">${item.available} avail · ${item.occupied} occ · ${item.total} total</span>
            </div>
            <div class="progress-track" aria-label="${escapeHTML(item.type)} occupancy ${occupiedPct}%">
              <div class="progress-fill" style="width: ${occupiedPct}%;"></div>
            </div>
          </div>`;
      })
      .join('');
  }

  /* ==========================================================================
   * RENDERER 2: ROOM MANAGEMENT (CARDS & TABLE VIEWS + FILTERS)
   * ========================================================================== */

  function renderRooms() {
    const rooms = window.HMSApp.getRooms({
      type: uiState.roomTypeFilter,
      status: uiState.roomStatusFilter,
    });

    const countLabel = document.getElementById('rooms-count-label');
    countLabel.textContent = `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'}`;

    const container = document.getElementById('rooms-container');

    if (rooms.length === 0) {
      container.innerHTML = `
        <div class="panel">
          <div class="empty-state">
            <p class="empty-title">No rooms match the selected filters</p>
            <p class="empty-subtitle">Adjust the room type or status filter, or add a new room to inventory.</p>
            <button type="button" class="btn btn-secondary" data-action="reset-room-filters">
              Reset Filters
            </button>
          </div>
        </div>`;
      return;
    }

    if (uiState.roomViewMode === 'cards') {
      container.innerHTML = `
        <div class="rooms-grid">
          ${rooms
            .map((room) => {
              const media = window.HMSApp.getRoomMedia(room.type);
              const activeGuest =
                room.status === 'Occupied'
                  ? window.HMSApp.getActiveBookingForRoom(room.id)
                  : null;

              const guestLine = activeGuest
                ? `Guest: <strong>${escapeHTML(activeGuest.guestName)}</strong>`
                : room.status === 'Maintenance'
                ? 'Temporarily offline for maintenance'
                : 'Ready for immediate check-in';

              const quickBookBtn =
                room.status === 'Available'
                  ? `<button type="button" class="btn btn-primary btn-sm" data-action="quick-book" data-id="${escapeHTML(room.id)}">Check In</button>`
                  : '';

              return `
                <article class="room-card">
                  ${renderRoomMediaHTML(room.type, room.roomNumber, {
                    badgeHTML: renderStatusBadge(room.status),
                  })}
                  <div class="room-card-body">
                    <div class="room-card-top">
                      <div>
                        <div class="room-card-number tabular-nums">Room ${escapeHTML(room.roomNumber)}</div>
                        <div class="room-card-type">${escapeHTML(room.type)} · ${escapeHTML(media.size)} · ${escapeHTML(media.capacity)}</div>
                      </div>
                    </div>

                    <div class="room-card-amenities">${escapeHTML(media.amenities)}</div>

                    <div class="room-card-rate">
                      ${escapeHTML(window.HMSApp.formatINR(room.pricePerNight))} <span>/ night</span>
                    </div>

                    <div class="room-card-guest">${guestLine}</div>

                    <div class="room-card-footer">
                      <div>${quickBookBtn}</div>
                      <div class="room-card-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-action="edit-room" data-id="${escapeHTML(room.id)}">
                          Edit
                        </button>
                        <button type="button" class="btn btn-ghost-danger btn-sm" data-action="delete-room" data-id="${escapeHTML(room.id)}">
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                </article>`;
            })
            .join('')}
        </div>`;
    } else {
      // Structured Table View with crisp room thumbnail preview (responsive on phones)
      container.innerHTML = `
        <div class="panel">
          <div class="table-wrap">
            <table class="data-table responsive-stack-table">
              <thead>
                <tr>
                  <th>Room</th>
                  <th>Type &amp; Specs</th>
                  <th class="text-right">Price / Night (₹)</th>
                  <th>Status</th>
                  <th>Current Guest</th>
                  <th class="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${rooms
                  .map((room) => {
                    const media = window.HMSApp.getRoomMedia(room.type);
                    const activeGuest =
                      room.status === 'Occupied'
                        ? window.HMSApp.getActiveBookingForRoom(room.id)
                        : null;

                    const quickBookBtn =
                      room.status === 'Available'
                        ? `<button type="button" class="btn btn-primary btn-sm" data-action="quick-book" data-id="${escapeHTML(room.id)}">Check In</button>`
                        : '';

                    return `
                      <tr>
                        <td class="cell-mobile-header" data-label="Room">
                          <div class="table-room-cell">
                            ${renderRoomMediaHTML(room.type, room.roomNumber, {
                              extraClass: 'table-room-thumb',
                            })}
                            <span class="cell-primary tabular-nums">Room ${escapeHTML(room.roomNumber)}</span>
                          </div>
                        </td>
                        <td data-label="Type &amp; Specs">
                          <span>
                            <span class="cell-primary">${escapeHTML(room.type)}</span>
                            <span class="cell-secondary">${escapeHTML(media.size)} · ${escapeHTML(media.capacity)}</span>
                          </span>
                        </td>
                        <td class="text-right tabular-nums" data-label="Price / Night">${escapeHTML(window.HMSApp.formatINR(room.pricePerNight))}</td>
                        <td data-label="Status">${renderStatusBadge(room.status)}</td>
                        <td data-label="Current Guest">${activeGuest ? escapeHTML(activeGuest.guestName) : '<span style="color:var(--text-muted);">—</span>'}</td>
                        <td class="text-right cell-mobile-actions" data-label="Actions">
                          <div class="row-actions">
                            ${quickBookBtn}
                            <button type="button" class="btn btn-secondary btn-sm" data-action="edit-room" data-id="${escapeHTML(room.id)}">
                              Edit
                            </button>
                            <button type="button" class="btn btn-ghost-danger btn-sm" data-action="delete-room" data-id="${escapeHTML(room.id)}">
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>`;
    }
  }

  /* ==========================================================================
   * ROOM MODAL (ADD / EDIT)
   * ========================================================================== */

  function openRoomModal(roomToEdit = null) {
    const form = document.getElementById('room-form');
    const errorEl = document.getElementById('room-form-error');
    errorEl.hidden = true;
    errorEl.textContent = '';

    if (roomToEdit) {
      document.getElementById('room-modal-title').textContent = `Edit Room ${roomToEdit.roomNumber}`;
      document.getElementById('room-form-submit-btn').textContent = 'Update Room';
      document.getElementById('room-id-input').value = roomToEdit.id;
      document.getElementById('room-number-input').value = roomToEdit.roomNumber;
      document.getElementById('room-type-input').value = roomToEdit.type;
      document.getElementById('room-price-input').value = roomToEdit.pricePerNight;
      document.getElementById('room-status-input').value = roomToEdit.status;
    } else {
      form.reset();
      document.getElementById('room-modal-title').textContent = 'Add New Room';
      document.getElementById('room-form-submit-btn').textContent = 'Save Room';
      document.getElementById('room-id-input').value = '';
      document.getElementById('room-type-input').value = 'Deluxe';
      document.getElementById('room-status-input').value = 'Available';
    }

    openModal('room-modal');
    setTimeout(() => document.getElementById('room-number-input').focus(), 40);
  }

  function handleRoomFormSubmit(event) {
    event.preventDefault();
    const errorEl = document.getElementById('room-form-error');
    const roomId = document.getElementById('room-id-input').value.trim();

    const payload = {
      roomNumber: document.getElementById('room-number-input').value,
      type: document.getElementById('room-type-input').value,
      pricePerNight: document.getElementById('room-price-input').value,
      status: document.getElementById('room-status-input').value,
    };

    const result = roomId
      ? window.HMSApp.updateRoom(roomId, payload)
      : window.HMSApp.addRoom(payload);

    if (!result.ok) {
      errorEl.textContent = result.error;
      errorEl.hidden = false;
      return;
    }

    closeModal('room-modal');
    refreshAllViews();
    showToast(
      roomId
        ? `Room ${result.room.roomNumber} updated successfully.`
        : `Room ${result.room.roomNumber} added to inventory.`,
      'success'
    );
  }

  function handleDeleteRoomRequest(roomId) {
    const room = window.HMSApp.getRoomById(roomId);
    if (!room) return;

    // Immediately enforce business rule blocking deletion of Occupied rooms
    if (room.status === 'Occupied') {
      const check = window.HMSApp.deleteRoom(roomId);
      showToast(check.error, 'error');
      return;
    }

    openConfirmDialog({
      title: `Delete Room ${room.roomNumber}?`,
      message: `This will permanently remove Room ${room.roomNumber} (${room.type}) from your local room inventory.`,
      confirmLabel: 'Delete Room',
      onConfirm: () => {
        const result = window.HMSApp.deleteRoom(roomId);
        if (!result.ok) {
          showToast(result.error, 'error');
          return;
        }
        refreshAllViews();
        showToast(`Room ${room.roomNumber} deleted.`, 'success');
      },
    });
  }

  /* ==========================================================================
   * RENDERER 3: NEW BOOKING FORM & LIVE GST BILLING CALCULATOR
   * ========================================================================== */

  function renderBookingForm(preselectRoomId) {
    const availableRooms = window.HMSApp.getAvailableRooms();
    const selectEl = document.getElementById('booking-room-select');
    const noRoomsHint = document.getElementById('booking-no-rooms-hint');
    const submitBtn = document.getElementById('btn-submit-booking');
    const errorEl = document.getElementById('booking-form-error');
    errorEl.hidden = true;

    const currentSelection = preselectRoomId || selectEl.value;

    if (availableRooms.length === 0) {
      selectEl.innerHTML = `<option value="">No available rooms right now</option>`;
      selectEl.disabled = true;
      submitBtn.disabled = true;
      noRoomsHint.hidden = false;
    } else {
      selectEl.disabled = false;
      submitBtn.disabled = false;
      noRoomsHint.hidden = true;

      selectEl.innerHTML = availableRooms
        .map(
          (room) =>
            `<option value="${escapeHTML(room.id)}">Room ${escapeHTML(room.roomNumber)} — ${escapeHTML(room.type)} (${escapeHTML(window.HMSApp.formatINR(room.pricePerNight))}/night)</option>`
        )
        .join('');

      if (currentSelection && availableRooms.some((r) => r.id === currentSelection)) {
        selectEl.value = currentSelection;
      }
    }

    // Set sensible default dates (Today -> Tomorrow) if inputs are empty
    const checkInInput = document.getElementById('booking-checkin');
    const checkOutInput = document.getElementById('booking-checkout');
    if (!checkInInput.value) {
      checkInInput.value = window.HMSStorage.getRelativeDate(0);
    }
    if (!checkOutInput.value) {
      checkOutInput.value = window.HMSStorage.getRelativeDate(1);
    }

    updateLiveBillSummary();
  }

  /**
   * Recalculates stay nights, base room tariff, CGST (6%), SGST (6%),
   * and Grand Total (₹) in real time whenever room or dates change.
   */
  function updateLiveBillSummary() {
    const roomId = document.getElementById('booking-room-select').value;
    const checkIn = document.getElementById('booking-checkin').value;
    const checkOut = document.getElementById('booking-checkout').value;

    const room = roomId ? window.HMSApp.getRoomById(roomId) : null;
    const nights = window.HMSApp.calculateNights(checkIn, checkOut);
    const hasDateError = Boolean(checkIn && checkOut && nights <= 0);

    document.getElementById('summary-date-warning').hidden = !hasDateError;

    // Update live selected room photo preview & details
    const photoWrap = document.getElementById('summary-room-photo-wrap');
    const amenitiesEl = document.getElementById('summary-room-amenities');

    if (room) {
      const media = window.HMSApp.getRoomMedia(room.type);
      if (photoWrap) {
        photoWrap.hidden = false;
        photoWrap.innerHTML = renderRoomMediaHTML(room.type, room.roomNumber);
      }
      if (amenitiesEl) {
        amenitiesEl.textContent = `${media.size} · ${media.amenities}`;
      }
    } else {
      if (photoWrap) {
        photoWrap.hidden = true;
        photoWrap.innerHTML = '';
      }
      if (amenitiesEl) {
        amenitiesEl.textContent = '';
      }
    }

    document.getElementById('summary-room-title').textContent = room
      ? `Room ${room.roomNumber} · ${room.type}`
      : 'No room selected';
    document.getElementById('summary-room-rate').textContent = room
      ? `${window.HMSApp.formatINR(room.pricePerNight)} / night`
      : '₹0 / night';

    document.getElementById('summary-checkin').textContent = checkIn
      ? window.HMSApp.formatDateDisplay(checkIn)
      : '—';
    document.getElementById('summary-checkout').textContent = checkOut
      ? window.HMSApp.formatDateDisplay(checkOut)
      : '—';

    if (room && nights > 0) {
      const bill = window.HMSApp.calculateBill(room.pricePerNight, nights);
      document.getElementById('summary-nights').textContent =
        `${bill.nights} ${bill.nights === 1 ? 'night' : 'nights'}`;
      document.getElementById('summary-base-amount').textContent = window.HMSApp.formatINR(
        bill.baseAmount
      );
      document.getElementById('summary-cgst').textContent = window.HMSApp.formatINR(bill.cgst);
      document.getElementById('summary-sgst').textContent = window.HMSApp.formatINR(bill.sgst);
      document.getElementById('summary-grand-total').textContent = window.HMSApp.formatINR(
        bill.totalAmount
      );
    } else {
      document.getElementById('summary-nights').textContent = '0 nights';
      document.getElementById('summary-base-amount').textContent = '₹0';
      document.getElementById('summary-cgst').textContent = '₹0';
      document.getElementById('summary-sgst').textContent = '₹0';
      document.getElementById('summary-grand-total').textContent = '₹0';
    }
  }

  function handleBookingFormSubmit(event) {
    event.preventDefault();
    const errorEl = document.getElementById('booking-form-error');
    errorEl.hidden = true;

    const payload = {
      roomId: document.getElementById('booking-room-select').value,
      guestName: document.getElementById('booking-guest-name').value,
      phone: document.getElementById('booking-phone').value,
      idProof: document.getElementById('booking-id-proof').value,
      checkIn: document.getElementById('booking-checkin').value,
      checkOut: document.getElementById('booking-checkout').value,
    };

    const result = window.HMSApp.createBooking(payload);
    if (!result.ok) {
      errorEl.textContent = result.error;
      errorEl.hidden = false;
      return;
    }

    // Reset guest inputs and refresh dates
    document.getElementById('new-booking-form').reset();
    document.getElementById('booking-checkin').value = window.HMSStorage.getRelativeDate(0);
    document.getElementById('booking-checkout').value = window.HMSStorage.getRelativeDate(1);

    refreshAllViews();
    showToast(
      `${result.booking.guestName} checked into Room ${result.booking.roomNumber}. Room marked Occupied.`,
      'success'
    );
    switchTab('bookings');
  }

  /* ==========================================================================
   * RENDERER 4: BOOKINGS & HISTORY TABLE + CHECK-OUT + PRINTABLE GST INVOICE
   * ========================================================================== */

  function renderBookings() {
    const bookings = window.HMSApp.getBookings({
      search: uiState.bookingSearch,
      status: uiState.bookingStatusFilter,
    });

    document.getElementById('bookings-count-label').textContent =
      `${bookings.length} ${bookings.length === 1 ? 'record' : 'records'}`;

    const tbody = document.getElementById('bookings-tbody');
    const emptyState = document.getElementById('bookings-empty-state');

    if (bookings.length === 0) {
      tbody.innerHTML = '';
      emptyState.hidden = false;
      return;
    }

    emptyState.hidden = true;
    tbody.innerHTML = bookings
      .map((booking) => {
        const checkOutBtn =
          booking.status === 'Checked-In'
            ? `<button type="button" class="btn btn-primary btn-sm" data-action="checkout-booking" data-id="${escapeHTML(booking.id)}">Check-Out</button>`
            : '';

        return `
          <tr>
            <td class="tabular-nums cell-primary" data-label="Invoice ID">${escapeHTML(booking.id)}</td>
            <td class="cell-mobile-header" data-label="Guest">
              <div>
                <span class="cell-primary">${escapeHTML(booking.guestName)}</span>
                <span class="cell-secondary">${escapeHTML(booking.phone)} · ${escapeHTML(booking.idProof)}</span>
              </div>
            </td>
            <td class="tabular-nums" data-label="Room">Room ${escapeHTML(booking.roomNumber)}</td>
            <td class="tabular-nums" data-label="Stay Dates">
              <span>
                ${escapeHTML(window.HMSApp.formatDateDisplay(booking.checkIn))}
                <span class="cell-secondary">to ${escapeHTML(window.HMSApp.formatDateDisplay(booking.checkOut))}</span>
              </span>
            </td>
            <td class="text-right tabular-nums" data-label="Nights">${booking.nights}</td>
            <td class="text-right tabular-nums cell-primary" data-label="Total (₹)">${escapeHTML(window.HMSApp.formatINR(booking.totalAmount))}</td>
            <td data-label="Status">${renderStatusBadge(booking.status)}</td>
            <td class="text-right cell-mobile-actions" data-label="Actions">
              <div class="row-actions">
                ${checkOutBtn}
                <button type="button" class="btn btn-secondary btn-sm" data-action="view-invoice" data-id="${escapeHTML(booking.id)}">
                  Invoice
                </button>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  /**
   * Executes one-click Check-Out, frees the room, updates UI, and launches the Invoice Modal.
   * @param {string} bookingId
   */
  function handleCheckOut(bookingId) {
    const result = window.HMSApp.checkOutBooking(bookingId);
    if (!result.ok) {
      showToast(result.error, 'error');
      return;
    }

    refreshAllViews();
    showToast(
      `${result.booking.guestName} checked out. Room ${result.booking.roomNumber} is now Available.`,
      'success'
    );
    openInvoiceModal(result.booking);
  }

  /**
   * Renders the itemized GST Tax Invoice inside #invoice-print-area and opens the modal.
   * @param {Object} booking
   */
  function openInvoiceModal(booking) {
    if (!booking) return;
    const hotel = window.HMSStorage.HOTEL_INFO;
    const bill = window.HMSApp.getInvoiceBreakdown(booking);
    const issuedDate = window.HMSApp.formatDateDisplay(window.HMSStorage.getRelativeDate(0));

    const printArea = document.getElementById('invoice-print-area');
    printArea.innerHTML = `
      <div class="invoice-top">
        <div>
          <h3 class="invoice-hotel-name">${escapeHTML(hotel.name)}</h3>
          <p class="invoice-hotel-meta">
            ${escapeHTML(hotel.address)}<br />
            Phone: ${escapeHTML(hotel.phone)} · Email: ${escapeHTML(hotel.email)}<br />
            GSTIN: <span class="tabular-nums">${escapeHTML(hotel.gstin)}</span>
          </p>
        </div>
        <div class="invoice-doc-block">
          <div class="invoice-doc-title">TAX INVOICE</div>
          <div class="invoice-doc-meta">
            Invoice No: ${escapeHTML(booking.id)}<br />
            Issued: ${escapeHTML(issuedDate)}<br />
            Status: ${escapeHTML(booking.status)}
          </div>
        </div>
      </div>

      <div class="invoice-parties">
        <div>
          <div class="invoice-block-label">Billed To</div>
          <div class="invoice-party-name">${escapeHTML(booking.guestName)}</div>
          <div class="invoice-party-line">Phone: ${escapeHTML(booking.phone)}</div>
          <div class="invoice-party-line">ID Proof: ${escapeHTML(booking.idProof)}</div>
        </div>
        <div>
          <div class="invoice-block-label">Stay Information</div>
          <div class="invoice-party-name">Room ${escapeHTML(booking.roomNumber)} (${escapeHTML(bill.roomType)})</div>
          <div class="invoice-party-line tabular-nums">
            Check-In: ${escapeHTML(window.HMSApp.formatDateDisplay(booking.checkIn))}
          </div>
          <div class="invoice-party-line tabular-nums">
            Check-Out: ${escapeHTML(window.HMSApp.formatDateDisplay(booking.checkOut))} (${bill.nights} ${bill.nights === 1 ? 'Night' : 'Nights'})
          </div>
        </div>
      </div>

      <table class="invoice-table">
        <thead>
          <tr>
            <th>Description</th>
            <th class="text-right">Rate / Night</th>
            <th class="text-right">Nights</th>
            <th class="text-right">Amount (INR)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <strong>Room Accommodation — Room ${escapeHTML(booking.roomNumber)}</strong><br />
              <span style="font-size:12px; color:var(--text-muted);">${escapeHTML(bill.roomType)} Category (HSN/SAC 996311)</span>
            </td>
            <td class="text-right tabular-nums">${escapeHTML(window.HMSApp.formatINR(bill.pricePerNight))}</td>
            <td class="text-right tabular-nums">${bill.nights}</td>
            <td class="text-right tabular-nums">${escapeHTML(window.HMSApp.formatINR(bill.baseAmount))}</td>
          </tr>
        </tbody>
      </table>

      <div class="invoice-totals">
        <div class="invoice-total-line">
          <span>Room Tariff Subtotal</span>
          <span class="tabular-nums">${escapeHTML(window.HMSApp.formatINR(bill.baseAmount))}</span>
        </div>
        <div class="invoice-total-line">
          <span>CGST (6%)</span>
          <span class="tabular-nums">${escapeHTML(window.HMSApp.formatINR(bill.cgst))}</span>
        </div>
        <div class="invoice-total-line">
          <span>SGST (6%)</span>
          <span class="tabular-nums">${escapeHTML(window.HMSApp.formatINR(bill.sgst))}</span>
        </div>
        <div class="invoice-total-line invoice-total-grand">
          <span>Grand Total (INR)</span>
          <span class="tabular-nums">${escapeHTML(window.HMSApp.formatINR(bill.totalAmount))}</span>
        </div>
      </div>

      <div class="invoice-footer-note">
        <div>
          Thank you for staying at <strong>${escapeHTML(hotel.name)}</strong>.<br />
          This is a computer-generated GST tax invoice.
        </div>
        <div class="invoice-sign">
          Authorized Front-Desk Signatory
        </div>
      </div>
    `;

    openModal('invoice-modal');
  }

  /* ==========================================================================
   * GLOBAL VIEW REFRESH & EVENT WIRING
   * ========================================================================== */

  function refreshAllViews() {
    renderDashboard();
    renderRooms();
    renderBookingForm();
    renderBookings();
  }

  function bindEvents() {
    // 1. Sidebar & mobile bottom bar tab navigation
    document.querySelectorAll('.nav-item[data-tab], .mobile-tab-btn[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 2. Quick jump links inside panels
    document.querySelectorAll('[data-nav-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.navJump));
    });

    // 2b. Dashboard Quick Action buttons (Check In Guest, Add Room, Available Rooms)
    document.querySelectorAll('[data-quick-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.quickAction;
        if (action === 'new-booking') {
          switchTab('booking');
        } else if (action === 'add-room') {
          switchTab('rooms');
          openRoomModal(null);
        } else if (action === 'view-available') {
          uiState.roomTypeFilter = 'All';
          uiState.roomStatusFilter = 'Available';
          document.getElementById('filter-room-type').value = 'All';
          document.getElementById('filter-room-status').value = 'Available';
          switchTab('rooms');
        }
      });
    });

    // 2c. Interactive Dashboard KPI cards (click any metric to jump to its filtered view)
    document.querySelectorAll('[data-kpi-jump]').forEach((card) => {
      card.addEventListener('click', () => {
        const target = card.dataset.kpiJump;
        if (target === 'all-rooms') {
          uiState.roomTypeFilter = 'All';
          uiState.roomStatusFilter = 'All';
          document.getElementById('filter-room-type').value = 'All';
          document.getElementById('filter-room-status').value = 'All';
          switchTab('rooms');
        } else if (target === 'available-rooms') {
          uiState.roomTypeFilter = 'All';
          uiState.roomStatusFilter = 'Available';
          document.getElementById('filter-room-type').value = 'All';
          document.getElementById('filter-room-status').value = 'Available';
          switchTab('rooms');
        } else if (target === 'occupied-rooms') {
          uiState.roomTypeFilter = 'All';
          uiState.roomStatusFilter = 'Occupied';
          document.getElementById('filter-room-type').value = 'All';
          document.getElementById('filter-room-status').value = 'Occupied';
          switchTab('rooms');
        } else if (target === 'active-guests') {
          uiState.bookingSearch = '';
          uiState.bookingStatusFilter = 'Checked-In';
          document.getElementById('bookings-search-input').value = '';
          document.querySelectorAll('[data-booking-status]').forEach((item) => {
            const active = item.dataset.bookingStatus === 'Checked-In';
            item.classList.toggle('is-active', active);
            item.setAttribute('aria-pressed', String(active));
          });
          switchTab('bookings');
        } else if (target === 'all-bookings') {
          uiState.bookingSearch = '';
          uiState.bookingStatusFilter = 'All';
          document.getElementById('bookings-search-input').value = '';
          document.querySelectorAll('[data-booking-status]').forEach((item) => {
            const active = item.dataset.bookingStatus === 'All';
            item.classList.toggle('is-active', active);
            item.setAttribute('aria-pressed', String(active));
          });
          switchTab('bookings');
        }
      });
    });

    // 2d. Dashboard Ready for Check-In card quick check-in button delegation
    const dashboardRoomsGrid = document.getElementById('dashboard-available-rooms');
    if (dashboardRoomsGrid) {
      dashboardRoomsGrid.addEventListener('click', (e) => {
        const target = e.target.closest('[data-action="quick-book"]');
        if (!target) return;
        switchTab('booking', { preselectRoomId: target.dataset.id });
      });
    }

    // 3. Mobile sidebar drawer controls
    document.getElementById('open-sidebar-btn').addEventListener('click', () => setSidebarOpen(true));
    document.getElementById('close-sidebar-btn').addEventListener('click', () => setSidebarOpen(false));
    document.getElementById('sidebar-backdrop').addEventListener('click', () => setSidebarOpen(false));

    // 4. Contextual Top Bar primary CTA
    document.getElementById('topbar-primary-btn').addEventListener('click', (e) => {
      const action = e.currentTarget.dataset.ctaAction;
      if (action === 'add-room') {
        openRoomModal(null);
      } else {
        switchTab('booking');
      }
    });

    // 5. Room Management filters, Cards/Table toggle, and Add Room button
    document.getElementById('filter-room-type').addEventListener('change', (e) => {
      uiState.roomTypeFilter = e.target.value;
      renderRooms();
    });

    document.getElementById('filter-room-status').addEventListener('change', (e) => {
      uiState.roomStatusFilter = e.target.value;
      renderRooms();
    });

    document.querySelectorAll('[data-room-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.roomViewMode = btn.dataset.roomView;
        document.querySelectorAll('[data-room-view]').forEach((item) => {
          const active = item.dataset.roomView === uiState.roomViewMode;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', String(active));
        });
        renderRooms();
      });
    });

    document.getElementById('btn-open-add-room').addEventListener('click', () => openRoomModal(null));

    // Event delegation for Room Cards / Table actions
    document.getElementById('rooms-container').addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const { action, id } = target.dataset;

      if (action === 'edit-room') {
        const room = window.HMSApp.getRoomById(id);
        if (room) openRoomModal(room);
      } else if (action === 'delete-room') {
        handleDeleteRoomRequest(id);
      } else if (action === 'quick-book') {
        switchTab('booking', { preselectRoomId: id });
      } else if (action === 'reset-room-filters') {
        uiState.roomTypeFilter = 'All';
        uiState.roomStatusFilter = 'All';
        document.getElementById('filter-room-type').value = 'All';
        document.getElementById('filter-room-status').value = 'All';
        renderRooms();
      }
    });

    // 6. Room Add/Edit form submission
    document.getElementById('room-form').addEventListener('submit', handleRoomFormSubmit);

    // 7. New Booking form & live billing listeners
    const bookingForm = document.getElementById('new-booking-form');
    bookingForm.addEventListener('submit', handleBookingFormSubmit);

    ['booking-room-select', 'booking-checkin', 'booking-checkout'].forEach((id) => {
      const el = document.getElementById(id);
      el.addEventListener('change', updateLiveBillSummary);
      el.addEventListener('input', updateLiveBillSummary);
    });

    document.getElementById('btn-clear-booking-form').addEventListener('click', () => {
      bookingForm.reset();
      document.getElementById('booking-form-error').hidden = true;
      document.getElementById('booking-checkin').value = window.HMSStorage.getRelativeDate(0);
      document.getElementById('booking-checkout').value = window.HMSStorage.getRelativeDate(1);
      renderBookingForm();
    });

    // 8. Bookings search, status filter, and row actions (Dashboard & Bookings tab)
    document.getElementById('bookings-search-input').addEventListener('input', (e) => {
      uiState.bookingSearch = e.target.value;
      renderBookings();
    });

    document.querySelectorAll('[data-booking-status]').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.bookingStatusFilter = btn.dataset.bookingStatus;
        document.querySelectorAll('[data-booking-status]').forEach((item) => {
          const active = item.dataset.bookingStatus === uiState.bookingStatusFilter;
          item.classList.toggle('is-active', active);
          item.setAttribute('aria-pressed', String(active));
        });
        renderBookings();
      });
    });

    document.getElementById('btn-reset-booking-filters').addEventListener('click', () => {
      uiState.bookingSearch = '';
      uiState.bookingStatusFilter = 'All';
      document.getElementById('bookings-search-input').value = '';
      document.querySelectorAll('[data-booking-status]').forEach((item) => {
        const active = item.dataset.bookingStatus === 'All';
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      renderBookings();
    });

    // Shared delegation for Check-Out & View Invoice across Dashboard and Bookings tables
    ['dashboard-recent-tbody', 'bookings-tbody'].forEach((tbodyId) => {
      document.getElementById(tbodyId).addEventListener('click', (e) => {
        const target = e.target.closest('[data-action]');
        if (!target) return;
        const { action, id } = target.dataset;

        if (action === 'checkout-booking') {
          handleCheckOut(id);
        } else if (action === 'view-invoice') {
          const booking = window.HMSApp.getBookingById(id);
          if (booking) openInvoiceModal(booking);
        }
      });
    });

    // 9. Print Invoice button
    document.getElementById('btn-print-invoice').addEventListener('click', () => {
      window.print();
    });

    // 10. Sidebar Utilities: Export JSON & Reset Demo Data
    document.getElementById('btn-export-json').addEventListener('click', () => {
      const fileName = window.HMSStorage.exportDataAsJSON();
      showToast(`Exported hotel backup to ${fileName}`, 'success');
    });

    document.getElementById('btn-reset-demo').addEventListener('click', () => {
      openConfirmDialog({
        title: 'Reset Demo Data?',
        message:
          'This will replace all current rooms and bookings in localStorage with the original 10-room demo dataset for Aura Grand Residency.',
        confirmLabel: 'Reset Demo Data',
        onConfirm: () => {
          window.HMSStorage.resetDemoData();
          uiState.roomTypeFilter = 'All';
          uiState.roomStatusFilter = 'All';
          uiState.bookingSearch = '';
          uiState.bookingStatusFilter = 'All';
          document.getElementById('filter-room-type').value = 'All';
          document.getElementById('filter-room-status').value = 'All';
          document.getElementById('bookings-search-input').value = '';
          document.querySelectorAll('[data-booking-status]').forEach((item) => {
            const active = item.dataset.bookingStatus === 'All';
            item.classList.toggle('is-active', active);
            item.setAttribute('aria-pressed', String(active));
          });
          refreshAllViews();
          showToast('Demo data restored cleanly.', 'success');
        },
      });
    });

    // 11. Confirmation Modal action execution
    document.getElementById('confirm-modal-action-btn').addEventListener('click', () => {
      const callback = uiState.pendingConfirmAction;
      uiState.pendingConfirmAction = null;
      closeModal('confirm-modal');
      if (typeof callback === 'function') {
        callback();
      }
    });

    // 12. Modal close buttons, backdrop clicks, and Escape key support
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          closeModal(overlay.id);
        }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay').forEach((overlay) => {
          if (!overlay.hidden) closeModal(overlay.id);
        });
        setSidebarOpen(false);
      }
    });
  }

  /* ==========================================================================
   * APPLICATION BOOTSTRAP
   * ========================================================================== */

  function init() {
    // 1. Seed localStorage if first launch (hms_rooms is null)
    window.HMSStorage.initStorage();

    // 2. Wire all UI event handlers
    bindEvents();

    // 3. Hydrate all views and open on Dashboard
    refreshAllViews();
    switchTab('dashboard');
  }

  document.addEventListener('DOMContentLoaded', init);

  // Expose UI API for debugging or viva inspection
  window.HMSUI = {
    switchTab,
    refreshAllViews,
    openInvoiceModal,
    showToast,
  };
})(window, document);
