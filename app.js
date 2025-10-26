/* -------------------------
   Smart Task Board — app.js
   ------------------------- */
/* Elements */
const boardEl = document.getElementById("board");
const addListBtn = document.getElementById("add-list-btn");
const modal = document.getElementById("modal");
const modalTitle = document.getElementById("modal-title");
const modalInput = document.getElementById("modal-input");
const deadlineInput = document.getElementById("deadline-input");
const modalForm = document.getElementById("modal-form");
const modalCancel = document.getElementById("modal-cancel");
const themeToggle = document.getElementById("theme-toggle");
const soundToggle = document.getElementById("sound-toggle");
const searchInput = document.getElementById("search-input");
const exportBtn = document.getElementById("export-btn");
const importBtn = document.getElementById("import-btn");
const fileInput = document.getElementById("file-input");
const toastContainer = document.getElementById("toast-container");

/* STATE */
let boardData = JSON.parse(localStorage.getItem("smartBoard")) || []; // { title, tasks: [{text, deadline}] }
let editingListIndex = null;
let editingTaskIndex = null;
let modalMode = ""; // 'list' | 'task' | 'edit-task' | 'edit-list'
let darkMode = localStorage.getItem("theme") !== "light";
let soundOn = localStorage.getItem("reminderSound") !== "off";
let notifiedTasks = new Set();

/* Initialize UI */
document.body.classList.toggle("light-mode", !darkMode);
themeToggle.textContent = darkMode ? "🌙" : "☀️";
soundToggle.textContent = soundOn ? "🔔" : "🔕";

/* ------- Utilities ------- */
function saveBoard(){ localStorage.setItem("smartBoard", JSON.stringify(boardData)); }
function playBeep(){ if(!soundOn) return; /* simple WebAudio beep */ try {
  const ctx = new (window.AudioContext||window.webkitAudioContext)();
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = "sine"; o.frequency.value = 880; g.gain.value = 0.06;
  o.connect(g); g.connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + 0.15);
} catch(e){ /* ignore if audio blocked */ } }

/* ------- RENDER ------- */
function renderBoard(){
  boardEl.innerHTML = "";
  const q = (searchInput.value || "").toLowerCase();

  boardData.forEach((list, li) => {
    const listEl = document.createElement("div");
    listEl.className = "list";
    listEl.dataset.index = li;

    listEl.innerHTML = `
      <div class="list-header">
        <div contenteditable="true" class="list-title" data-list-index="${li}">${escapeHtml(list.title)}</div>
        <div class="controls">
          <button class="icon-btn edit-list" title="Edit list">✎</button>
          <button class="delete-btn" title="Delete list">✖</button>
        </div>
      </div>
      <div class="tasks ${list.tasks.length === 0 ? "is-empty" : ""}" data-list-index="${li}"></div>
      <button class="add-task-btn">+ Add Task</button>
    `;

    boardEl.appendChild(listEl);

    const tasksContainer = listEl.querySelector(".tasks");

    list.tasks.forEach((task, ti) => {
      if (q && !task.text.toLowerCase().includes(q)) return;

      const taskEl = document.createElement("div");
      taskEl.className = "task";
      if (task.deadline && new Date(task.deadline + "T23:59:59") < new Date()) {
        taskEl.classList.add("overdue");
      }
      taskEl.draggable = true;
      taskEl.dataset.listIndex = li;
      taskEl.dataset.taskIndex = ti;

      const deadlineHtml = task.deadline ? `<span class="deadline">${escapeHtml(task.deadline)}</span>` : "";
      taskEl.innerHTML = `
        <div class="left">
          <div class="title">${escapeHtml(task.text)}</div>
          <div class="meta">${deadlineHtml}</div>
        </div>
        <div class="task-controls">
          <button class="icon-btn edit-task" title="Edit task">✎</button>
          <button class="icon-btn delete-task" title="Delete task">🗑</button>
        </div>
      `;
      tasksContainer.appendChild(taskEl);
    });
  });

  attachListeners();
  saveBoard();
}

/* escape text for safe insertion */
function escapeHtml(str){
  return String(str || "").replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

/* ------- EVENT ATTACHMENT ------- */
function attachListeners(){
  // list-level
  document.querySelectorAll(".add-task-btn").forEach(btn => btn.onclick = openAddTaskModal );
  document.querySelectorAll(".delete-btn").forEach(btn => btn.onclick = (e)=> {
    const idx = e.target.closest(".list").dataset.index; boardData.splice(idx,1); renderBoard();
  });
  document.querySelectorAll(".list-title").forEach(el => {
    el.oninput = (e) => {
      const idx = e.target.dataset.listIndex; boardData[idx].title = e.target.textContent.trim(); saveBoard();
    };
  });
  document.querySelectorAll(".edit-list").forEach(btn => btn.onclick = (e) => {
    const idx = e.target.closest(".list").querySelector(".list-title").dataset.listIndex;
    editingListIndex = idx; openModal("Edit List", "edit-list", boardData[idx].title, "");
  });

  // tasks-level
  document.querySelectorAll(".task").forEach(t => {
    t.ondblclick = (e) => openEditTaskModal(e.currentTarget.dataset.listIndex, e.currentTarget.dataset.taskIndex);
    t.querySelector(".edit-task").onclick = (e) => {
      e.stopPropagation();
      const li = e.target.closest(".task").dataset.listIndex;
      const ti = e.target.closest(".task").dataset.taskIndex;
      openEditTaskModal(li, ti);
    };
    t.querySelector(".delete-task").onclick = (e) => {
      e.stopPropagation();
      const li = e.target.closest(".task").dataset.listIndex;
      const ti = e.target.closest(".task").dataset.taskIndex;
      boardData[li].tasks.splice(ti,1); renderBoard();
    };

    // drag A
    t.addEventListener("dragstart", (ev) => {
      ev.dataTransfer.setData("text/plain", JSON.stringify({ fromList: t.dataset.listIndex, taskIndex: t.dataset.taskIndex }));
      // for older browsers visual:
      setTimeout(()=> t.style.display = "none", 0);
    });
    t.addEventListener("dragend", (ev)=> {
      t.style.display = "flex";
    });
  });

  // drop targets on each .tasks container (robust on empty)
  document.querySelectorAll(".tasks").forEach(container => {
    container.ondragover = (e) => e.preventDefault();
    container.ondrop = (e) => {
      e.preventDefault();
      const payload = e.dataTransfer.getData("text/plain");
      if(!payload) return;
      let data;
      try { data = JSON.parse(payload); } catch { return; }
      const fromList = Number(data.fromList);
      const taskIndex = Number(data.taskIndex);
      // Determine target list using container dataset
      const targetList = Number(container.dataset.listIndex);
      if (isNaN(targetList)) return;
      // If same list and dropped below, append to end
      const [moved] = boardData[fromList].tasks.splice(taskIndex,1);
      boardData[targetList].tasks.push(moved);
      renderBoard();
    };
  });
}

/* ------- MODAL ------- */
function openModal(title, mode, text = "", date = ""){
  modalMode = mode;
  modalTitle.textContent = title;
  modal.classList.remove("hidden"); modal.setAttribute("aria-hidden","false");
  modalInput.value = text || "";
  deadlineInput.value = date || "";
  modalInput.focus();
}

function closeModal(){ modal.classList.add("hidden"); modal.setAttribute("aria-hidden","true"); editingListIndex = null; editingTaskIndex = null; modalMode = ""; }

modalCancel.onclick = () => closeModal();

modalForm.onsubmit = (e) => {
  e.preventDefault();
  const text = modalInput.value.trim();
  const date = deadlineInput.value || "";
  if(!text) return;

  if(modalMode === "list"){
    boardData.push({ title: text, tasks: [] });
  } else if(modalMode === "task"){
    boardData[editingListIndex].tasks.push({ text, deadline: date });
  } else if(modalMode === "edit-task"){
    const li = Number(editingListIndex); const ti = Number(editingTaskIndex);
    if (boardData[li] && boardData[li].tasks[ti]) {
      boardData[li].tasks[ti].text = text;
      boardData[li].tasks[ti].deadline = date;
      // when editing a task, reset notification so user can re-notify if wanted
      notifiedTasks.delete(`${boardData[li].title}-${text}-${date}`);
    }
  } else if(modalMode === "edit-list"){
    if (boardData[editingListIndex]) boardData[editingListIndex].title = text;
  }

  closeModal();
  renderBoard();
};

/* helpers to open modals */
function openAddTaskModal(e){
  editingListIndex = e.target.closest(".list").dataset.index;
  openModal("New Task", "task", "", "");
}
function openEditTaskModal(li, ti){
  editingListIndex = li; editingTaskIndex = ti;
  const task = boardData[li].tasks[ti];
  openModal("Edit Task", "edit-task", task.text, task.deadline || "");
}

/* ------- TOP CONTROLS ------- */
addListBtn.onclick = ()=> openModal("New List", "list", "", "");
searchInput.oninput = () => renderBoard();

themeToggle.onclick = ()=>{
  darkMode = !darkMode;
  document.body.classList.toggle("light-mode", !darkMode);
  localStorage.setItem("theme", darkMode ? "dark" : "light");
  themeToggle.textContent = darkMode ? "🌙" : "☀️";
};

soundToggle.onclick = ()=>{
  soundOn = !soundOn;
  soundToggle.textContent = soundOn ? "🔔" : "🔕";
  localStorage.setItem("reminderSound", soundOn ? "on" : "off");
};

/* EXPORT / IMPORT */
exportBtn.onclick = ()=>{
  const dataStr = JSON.stringify(boardData, null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "smart-board-data.json";
  a.click();
};
importBtn.onclick = ()=> fileInput.click();
fileInput.onchange = (e)=>{
  const f = e.target.files[0]; if(!f) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const imported = JSON.parse(ev.target.result);
      if(Array.isArray(imported)) { boardData = imported; renderBoard(); }
      else alert("Invalid file format.");
    } catch(err){
      alert("Could not parse JSON.");
    }
  };
  reader.readAsText(f);
};

/* ------- TOASTS & REMINDERS ------- */
function showToast(message, type="upcoming"){
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.innerHTML = `<p>${message}</p>`;
  toastContainer.appendChild(t);
  // animate out
  setTimeout(()=> {
    t.style.opacity = "0"; t.style.transform = "translateX(40px)";
    setTimeout(()=> t.remove(), 500);
  }, 4200);
}

function checkDeadlines(){
  const now = new Date();
  boardData.forEach(list => {
    list.tasks.forEach(task => {
      if(!task.deadline) return;
      // treat deadline as end of day
      const taskDate = new Date(task.deadline + "T23:59:59");
      const diffMs = taskDate - now;
      const diffHours = diffMs / (1000 * 60 * 60);
      const key = `${list.title}-${task.text}-${task.deadline}`;
      if (notifiedTasks.has(key)) return;

      if (diffHours < 0) {
        showToast(`⚠️ Overdue: "${task.text}" (List: ${list.title})`, "overdue");
        playBeep();
        notifiedTasks.add(key);
      } else if (diffHours <= 24) {
        showToast(`⏰ Due soon: "${task.text}" — ${task.deadline}`, "upcoming");
        playBeep();
        notifiedTasks.add(key);
      }
    });
  });
}

/* run immediately and every minute */
setInterval(checkDeadlines, 60 * 1000);
checkDeadlines();

/* ------- Fix for empty-drop issue: ensure tasks containers accept drops even when empty
           (we also added min-height in CSS to give a target area) ------- */

/* ------- boot ------- */
renderBoard();

/* small safety: when editing a list title inline, pressing Enter should blur */
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && document.activeElement && document.activeElement.classList.contains("list-title")) {
    e.preventDefault();
    document.activeElement.blur();
  }
});
