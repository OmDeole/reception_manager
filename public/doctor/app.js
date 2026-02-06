// ============================================
// DOCTOR DASHBOARD
// ============================================

const API_BASE = '/api';
let socket;
let clinicInfo = null;
let currentPatientAppt = null;
let selectedDuration = null;
let selectedDate = 'today'; // 'today' or 'tomorrow'

// ============================================
// INITIALIZATION
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    initializeSocket();
    setupEventListeners();
    updateDate();
    loadAllData();
});

function initializeSocket() {
    socket = io();

    socket.on('connect', () => {
        console.log('Connected to server');
        socket.emit('subscribe:queue', 1);
    });

    socket.on('queue:updated', () => {
        loadQueue();
    });

    socket.on('doctor:status', (data) => {
        updateAvailabilityUI(data.status);
    });
}

function setupEventListeners() {
    document.getElementById('settings-btn').addEventListener('click', () => openSettings());
    document.getElementById('save-settings-btn').addEventListener('click', saveSettings);
    document.getElementById('add-walkin-btn').addEventListener('click', () => openModal('walkin-modal'));
    document.getElementById('confirm-walkin-btn').addEventListener('click', confirmWalkin);
    document.getElementById('complete-btn').addEventListener('click', completeConsultation);

    // Availability toggle
    document.getElementById('availability-toggle').addEventListener('change', toggleAvailability);

    // Date tabs
    document.querySelectorAll('.date-tab').forEach(tab => {
        tab.addEventListener('click', () => selectDate(tab.dataset.date));
    });

    // Duration buttons
    document.querySelectorAll('.duration-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.duration-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            selectedDuration = parseInt(btn.dataset.duration);
        });
    });
}

function selectDate(dateType) {
    selectedDate = dateType;
    document.querySelectorAll('.date-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.date === dateType);
    });
    loadQueue();
}

function updateDate() {
    const now = new Date();
    document.getElementById('current-date').textContent = now.toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
    });
}

async function loadAllData() {
    await Promise.all([
        loadClinicInfo(),
        loadQueue(),
        loadDoctorStatus()
    ]);
}

// ============================================
// DOCTOR AVAILABILITY
// ============================================
async function loadDoctorStatus() {
    try {
        const response = await fetch(`${API_BASE}/clinic/doctor-status`);
        const data = await response.json();
        updateAvailabilityUI(data.status);
    } catch (error) {
        console.error('Error loading doctor status:', error);
    }
}

async function toggleAvailability() {
    const toggle = document.getElementById('availability-toggle');
    const newStatus = toggle.checked ? 'available' : 'busy';

    try {
        await fetch(`${API_BASE}/clinic/doctor-status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });
        // UI will be updated via socket event
    } catch (error) {
        console.error('Error updating doctor status:', error);
        // Revert toggle on error
        toggle.checked = !toggle.checked;
    }
}

function updateAvailabilityUI(status) {
    const card = document.getElementById('availability-card');
    const icon = document.getElementById('availability-icon');
    const statusText = document.getElementById('availability-status');
    const toggle = document.getElementById('availability-toggle');

    if (status === 'available') {
        card.classList.remove('busy');
        icon.textContent = '🟢';
        statusText.textContent = 'Available';
        toggle.checked = true;
    } else {
        card.classList.add('busy');
        icon.textContent = '🔴';
        statusText.textContent = 'Busy';
        toggle.checked = false;
    }
}

// ============================================
// DATA LOADING
// ============================================
async function loadClinicInfo() {
    try {
        const response = await fetch(`${API_BASE}/clinic/settings`);
        clinicInfo = await response.json();
        document.getElementById('doctor-name').textContent = clinicInfo.doctor_name;
    } catch (error) {
        console.error('Failed to load clinic info:', error);
    }
}

async function loadQueue() {
    const date = getDateString(selectedDate);

    try {
        const response = await fetch(`${API_BASE}/queue?date=${date}`);
        const queue = await response.json();

        renderQueue(queue);
        updateStats(queue);
        updateCurrentPatient(queue);
    } catch (error) {
        console.error('Failed to load queue:', error);
    }
}

function getDateString(dateType) {
    const date = new Date();
    if (dateType === 'tomorrow') {
        date.setDate(date.getDate() + 1);
    }
    return date.toISOString().split('T')[0];
}

async function loadPatientHistory(patientId) {
    try {
        const response = await fetch(`${API_BASE}/patients/${patientId}/history`);
        const history = await response.json();

        const container = document.getElementById('history-list');
        const pastVisits = history.filter(h => h.status === 'completed').slice(0, 10);

        if (pastVisits.length === 0) {
            container.innerHTML = '<p class="empty-text">No previous visits</p>';
            return;
        }

        container.innerHTML = pastVisits.map(visit => `
            <div class="history-item">
                <span>${formatDate(visit.date)}</span>
                <span>${formatTime(visit.time_slot)}</span>
            </div>
        `).join('');
    } catch (error) {
        console.error('Failed to load history:', error);
    }
}

// ============================================
// RENDERING
// ============================================
function renderQueue(queue) {
    const container = document.getElementById('queue-list');
    const emptyState = document.getElementById('empty-queue');
    const emptyText = document.getElementById('empty-queue-text');

    // Show only waiting patients (not currently with doctor, not completed)
    const waitingQueue = queue.filter(appt =>
        ['scheduled', 'checked_in'].includes(appt.status)
    );

    if (waitingQueue.length === 0) {
        container.innerHTML = '';
        emptyText.textContent = selectedDate === 'tomorrow'
            ? 'No appointments scheduled for tomorrow'
            : 'No appointments for today';
        emptyState.classList.remove('hidden');
        return;
    }

    emptyState.classList.add('hidden');

    container.innerHTML = waitingQueue.map((appt, index) => `
        <div class="queue-item ${appt.status}" data-id="${appt.id}">
            <div class="queue-number">${index + 1}</div>
            <div class="queue-info">
                <div class="name">${appt.patient_name}</div>
                <div class="meta">${formatTime(appt.time_slot)} · ${appt.type === 'walkin' ? 'Walk-in' : 'Scheduled'}</div>
            </div>
            <span class="status-tag ${appt.status}">${appt.status === 'checked_in' ? 'Ready' : 'Waiting'}</span>
            ${appt.status === 'checked_in' ? `<button class="btn-next" onclick="startPatient(${appt.id}, ${appt.patient_id})">Next →</button>` : ''}
        </div>
    `).join('');
}

function updateStats(queue) {
    const total = queue.length;
    const completed = queue.filter(a => a.status === 'completed').length;
    const waiting = queue.filter(a => ['scheduled', 'checked_in'].includes(a.status)).length;
    const walkins = queue.filter(a => a.type === 'walkin').length;

    document.getElementById('total-today').textContent = total;
    document.getElementById('completed-count').textContent = completed;
    document.getElementById('waiting-count').textContent = waiting;
    document.getElementById('walkin-count').textContent = walkins;
}

function updateCurrentPatient(queue) {
    const current = queue.find(a => a.status === 'in_progress');
    const noPatient = document.getElementById('no-current-patient');
    const details = document.getElementById('current-patient-details');

    if (current) {
        currentPatientAppt = current;
        noPatient.classList.add('hidden');
        details.classList.remove('hidden');

        document.getElementById('patient-avatar').textContent = current.patient_name.charAt(0).toUpperCase();
        document.getElementById('patient-name').textContent = current.patient_name;
        document.getElementById('patient-phone').textContent = current.patient_phone;
        document.getElementById('appt-type').textContent = current.type === 'walkin' ? 'Walk-in' : 'Scheduled';
        document.getElementById('appt-type').className = `tag ${current.type}`;
        document.getElementById('appt-time').textContent = formatTime(current.time_slot);

        loadPatientHistory(current.patient_id);
    } else {
        currentPatientAppt = null;
        noPatient.classList.remove('hidden');
        details.classList.add('hidden');
        document.getElementById('history-list').innerHTML = '<p class="empty-text">Select a patient to view history</p>';
    }
}

// ============================================
// ACTIONS
// ============================================
async function startPatient(appointmentId, patientId) {
    try {
        await fetch(`${API_BASE}/queue/${appointmentId}/start`, { method: 'PUT' });
        showToast('Patient started');
        loadQueue();
    } catch (error) {
        console.error('Start failed:', error);
        showToast('Failed to start');
    }
}

async function completeConsultation() {
    if (!currentPatientAppt) return;

    try {
        await fetch(`${API_BASE}/queue/${currentPatientAppt.id}/complete`, { method: 'PUT' });
        showToast('Consultation completed');
        loadQueue();
    } catch (error) {
        console.error('Complete failed:', error);
        showToast('Failed to complete');
    }
}

// ============================================
// WALK-IN
// ============================================
async function confirmWalkin() {
    const phone = document.getElementById('walkin-phone').value.trim();
    const name = document.getElementById('walkin-name').value.trim();

    if (!phone || phone.length !== 10) {
        showToast('Please enter a valid 10-digit phone number');
        return;
    }

    if (!name) {
        showToast('Please enter patient name');
        return;
    }

    try {
        // Create patient
        const patientRes = await fetch(`${API_BASE}/patients`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, name })
        });
        const patient = await patientRes.json();

        // Add walk-in
        await fetch(`${API_BASE}/queue/walkin`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ patientId: patient.id })
        });

        closeModal('walkin-modal');
        document.getElementById('walkin-phone').value = '';
        document.getElementById('walkin-name').value = '';

        showToast('Walk-in patient added');
        loadQueue();
    } catch (error) {
        console.error('Walk-in failed:', error);
        showToast('Failed to add walk-in');
    }
}

// ============================================
// SETTINGS
// ============================================
async function openSettings() {
    if (clinicInfo) {
        document.getElementById('clinic-name').value = clinicInfo.name || '';
        document.getElementById('doctor-name-input').value = clinicInfo.doctor_name || '';
        document.getElementById('start-time').value = clinicInfo.start_time || '09:00';
        document.getElementById('end-time').value = clinicInfo.end_time || '18:00';
        document.getElementById('break-start').value = clinicInfo.break_start || '13:00';
        document.getElementById('break-end').value = clinicInfo.break_end || '14:00';

        // Set active duration
        document.querySelectorAll('.duration-btn').forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.dataset.duration) === clinicInfo.slot_duration);
        });
        selectedDuration = clinicInfo.slot_duration;
    }

    // Add listeners for working hours calculation
    const timeInputs = ['start-time', 'end-time', 'break-start', 'break-end'];
    timeInputs.forEach(id => {
        document.getElementById(id).addEventListener('change', calculateWorkingHours);
    });

    calculateWorkingHours();
    openModal('settings-modal');
}

function calculateWorkingHours() {
    const start = document.getElementById('start-time').value;
    const end = document.getElementById('end-time').value;
    const breakStart = document.getElementById('break-start').value;
    const breakEnd = document.getElementById('break-end').value;

    if (!start || !end || !breakStart || !breakEnd) return;

    const toMinutes = (time) => {
        const [h, m] = time.split(':').map(Number);
        return h * 60 + m;
    };

    let totalMinutes = toMinutes(end) - toMinutes(start);
    const breakMinutes = toMinutes(breakEnd) - toMinutes(breakStart);

    // Subtract break duration calculation
    if (breakMinutes > 0) {
        totalMinutes -= breakMinutes;
    }

    if (totalMinutes < 0) totalMinutes = 0;

    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    let text = `${hours} hours`;
    if (minutes > 0) text += ` ${minutes} mins`;

    document.getElementById('total-working-hours').textContent = text;
}

async function saveSettings() {
    const settings = {
        name: document.getElementById('clinic-name').value,
        doctorName: document.getElementById('doctor-name-input').value,
        slotDuration: selectedDuration,
        startTime: document.getElementById('start-time').value,
        endTime: document.getElementById('end-time').value,
        breakStart: document.getElementById('break-start').value,
        breakEnd: document.getElementById('break-end').value
    };

    try {
        await fetch(`${API_BASE}/clinic/settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(settings)
        });

        closeModal('settings-modal');
        showToast('Settings saved');
        loadClinicInfo();
    } catch (error) {
        console.error('Save settings failed:', error);
        showToast('Failed to save settings');
    }
}

// ============================================
// UI HELPERS
// ============================================
function openModal(modalId) {
    document.getElementById(modalId).classList.remove('hidden');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.add('hidden');
}

function showToast(message) {
    const toast = document.getElementById('toast');
    document.getElementById('toast-message').textContent = message;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 3000);
}

function formatTime(timeStr) {
    if (!timeStr) return '--';
    const [hours, mins] = timeStr.split(':');
    const h = parseInt(hours);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12}:${mins} ${ampm}`;
}

function formatDate(dateStr) {
    const date = new Date(dateStr + 'T00:00:00');
    return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// Global functions
window.startPatient = startPatient;
window.closeModal = closeModal;
