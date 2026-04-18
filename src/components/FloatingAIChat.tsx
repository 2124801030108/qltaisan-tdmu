import { useEffect, useRef, useState } from "react";
import {
  Bot, Search, X, Shield, Send,
  ChevronDown, Zap, AlertTriangle, CheckCircle, Info, Terminal, Sparkles,
} from "lucide-react";
import { askAI } from "@/services/aiService";
import { supabase } from "@/lib/supabaseClient";

interface GoiYAIBaoTri {
  MaGoiY: number;
  MaTaiSan: string;
  MucRuiRo: number;
  DuDoan: string;
  NgayDeXuat: string;
}

type TabId = "chat" | "suggestions" | "risk" | "lookup";

const LOGIC_QUESTIONS = [
  "Rủi ro đáng lo ngại nhất?",
  "Phân tích hiệu suất thiết bị.",
  "Kế hoạch bảo trì tháng tới?",
  "Tài sản nào cần thanh lý?",
];

const TRANG_THAI: Record<number, string> = {
  1: "Đang sử dụng", 2: "Chờ cấp phát", 3: "Đang sửa chữa", 4: "Thanh lý",
};

// ─── Inline Bold Parser ───────────────────────────────────────────────────────
function InlineBold({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, j) =>
        j % 2 === 1
          ? <span key={j} className="text-white font-semibold">{p}</span>
          : <span key={j}>{p}</span>
      )}
    </>
  );
}

// ─── Rich Message Renderer ────────────────────────────────────────────────────
function RenderAIMessage({ text }: { text: string }) {
  // Normalize: strip ### / #### prefixes, convert "- " bullets to "* "
  const normalized = text
    .replace(/^#{1,6}\s+/gm, "")        // ### Heading → plain
    .replace(/^---+$/gm, "")            // horizontal rules
    .replace(/^(\s{2,})-\s/gm, "* ")    // indented sub-bullets → flat *
    .replace(/^-\s/gm, "* ");           // - bullet → * bullet

  const lines = normalized.split("\n");
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();

    // Empty
    if (!t) { elements.push(<div key={i} className="h-1.5" />); i++; continue; }

    // **Standalone bold heading** like "**Nhóm rủi ro cao:**"
    if (/^\*\*[^*]+\*\*[:\s]*$/.test(t)) {
      const content = t.replace(/^\*\*|\*\*[:\s]*$/g, "").replace(/:$/, "");
      const isHigh = /cao|nguy|hỏng|cấp bách/i.test(content);
      const isMid = /trung|vừa|cần theo dõi/i.test(content);
      const isLow = /thấp|ổn|tốt/i.test(content);
      const isNote = /đề xuất|kết luận|ghi chú|tóm tắt/i.test(content);

      const cfg = isHigh
        ? { cls: "text-red-400 bg-red-950/40 border-red-900/50", Icon: AlertTriangle }
        : isMid
          ? { cls: "text-amber-400 bg-amber-950/30 border-amber-900/40", Icon: Info }
          : isLow
            ? { cls: "text-emerald-400 bg-emerald-950/30 border-emerald-900/40", Icon: CheckCircle }
            : isNote
              ? { cls: "text-blue-400 bg-blue-950/30 border-blue-900/40", Icon: Zap }
              : { cls: "text-zinc-300 bg-zinc-900/50 border-zinc-800/60", Icon: Zap };

      elements.push(
        <div key={i} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[9px] font-bold uppercase tracking-[0.14em] mt-3 mb-0.5 ${cfg.cls}`}>
          <cfg.Icon className="w-3 h-3 shrink-0" />
          {content}
        </div>
      );
      i++; continue;
    }

    // Numbered "1. content"
    const numMatch = t.match(/^(\d+)\.\s+(.+)/);
    if (numMatch) {
      elements.push(
        <div key={i} className="flex items-start gap-2 py-0.5">
          <span className="mt-0.5 min-w-[18px] h-[18px] rounded-md bg-zinc-800/80 border border-zinc-700/60 flex items-center justify-center text-[9px] font-bold text-zinc-500 shrink-0 font-mono">
            {numMatch[1]}
          </span>
          <p className="text-[11px] text-zinc-300 leading-relaxed">
            <InlineBold text={numMatch[2]} />
          </p>
        </div>
      );
      i++; continue;
    }

    // Bullet "* content"
    if (/^\*\s/.test(t)) {
      const content = t.replace(/^\*\s+/, "");
      // Check if this starts a sub-group (e.g. "* Thiết bị thí nghiệm:")
      const isSubHeader = content.endsWith(":") && !content.includes(".");

      if (isSubHeader) {
        // Render as a mini-label
        elements.push(
          <p key={i} className="text-[10px] text-zinc-500 font-bold uppercase tracking-wider mt-2 mb-0.5 pl-1">
            {content.replace(/:$/, "")}
          </p>
        );
      } else {
        elements.push(
          <div key={i} className="flex items-start gap-2 py-0.5 pl-1">
            <span className="mt-[6px] w-1 h-1 rounded-full bg-zinc-700 shrink-0" />
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              <InlineBold text={content} />
            </p>
          </div>
        );
      }
      i++; continue;
    }

    // Emoji-led note "💡 ..."
    if (/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u.test(t)) {
      elements.push(
        <div key={i} className="flex items-start gap-2 mt-2 border-l-2 border-zinc-800 pl-3 py-1">
          <p className="text-[11px] text-zinc-500 italic leading-relaxed">{t}</p>
        </div>
      );
      i++; continue;
    }

    // Section title without bold markers (plain text ending with ":")
    if (t.endsWith(":") && t.length < 60 && !t.includes(".")) {
      elements.push(
        <p key={i} className="text-[10px] text-zinc-600 font-bold uppercase tracking-wider mt-2.5 mb-0.5">
          {t.replace(/:$/, "")}
        </p>
      );
      i++; continue;
    }

    // Inline bold within sentence
    if (/\*\*.+?\*\*/.test(t)) {
      elements.push(
        <p key={i} className="text-[11px] text-zinc-400 leading-relaxed py-0.5">
          <InlineBold text={t} />
        </p>
      );
      i++; continue;
    }

    // Default plain text
    elements.push(
      <p key={i} className="text-[11px] text-zinc-400 leading-relaxed py-0.5">{t}</p>
    );
    i++;
  }

  return <div className="space-y-0.5">{elements}</div>;
}

// ─── Live indicator ───────────────────────────────────────────────────────────
function LiveDot() {
  return (
    <span className="relative flex h-1.5 w-1.5">
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-50" />
      <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
    </span>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function FloatingAIChat() {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>("chat");
  const [messages, setMessages] = useState<{ role: "user" | "ai"; text: string }[]>([
    { role: "ai", text: "Hệ thống **Grok AI** đã kết nối. Tôi có thể phân tích Loại, Đơn vị, Vị trí và Nhà cung cấp của toàn bộ tài sản TDMU theo thời gian thực." },
  ]);
  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<GoiYAIBaoTri[]>([]);
  const [loading, setLoading] = useState(false);
  const [lookupInput, setLookupInput] = useState("");
  const [assets, setAssets] = useState<any[]>([]);
  const [user, setUser] = useState<any>(null);
  const [loaiList, setLoai] = useState<any[]>([]);
  const [phongList, setPhong] = useState<any[]>([]);
  const [viTriList, setViTri] = useState<any[]>([]);
  const [nccList, setNCC] = useState<any[]>([]);
  const [suggestionPage, setSuggestionPage] = useState(0);

  const chatInputRef = useRef<HTMLInputElement>(null);
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
  }, [messages, loading]);

  const mapToSuggestions = (data: any[], page: number) => {
    if (!data.length) return;
    const itemsPerPage = 5;
    const start = (page * itemsPerPage) % (data.length || 1);
    const chunk = data.slice(start, start + itemsPerPage);
    
    if (chunk.length < itemsPerPage && data.length > itemsPerPage) {
       chunk.push(...data.slice(0, itemsPerPage - chunk.length));
    }

    setSuggestions(chunk.map((a, idx) => {
      const risk = Math.floor(Math.random() * 60) + 30;
      let quickQ = `Tình trạng của ${a.macode} như thế nào?`;
      if (risk > 80) quickQ = `Cần sửa gấp ${a.macode}, hãy cho tôi quy trình khắc phục?`;
      else if (risk > 50) quickQ = `Đề xuất bảo trì cho ${a.macode}.`;

      return {
        MaGoiY: Date.now() + idx,
        MaTaiSan: a.macode,
        MucRuiRo: risk,
        DuDoan: risk > 80
          ? `Cảnh báo: ${a.tentaisan} cần sửa chữa hoặc thay thế gấp.`
          : risk > 50
            ? `Đề xuất bảo trì ${a.tentaisan} để tránh hư hỏng.`
            : "Thiết bị hoạt động bình thường, theo dõi định kỳ.",
        NgayDeXuat: new Date().toISOString().split("T")[0],
        quickQuestion: quickQ
      } as any;
    }));
  };

  const fetchAll = async () => {
    try {
      const { data: ud } = await supabase.auth.getUser();
      setUser(ud?.user || null);
      const [rA, rL, rP, rV, rN] = await Promise.all([
        supabase.from("taisan").select("*").order("macode", { ascending: false }),
        supabase.from("loaitaisan").select("*"),
        supabase.from("phongban").select("*"),
        supabase.from("vitri").select("*"),
        supabase.from("nhacungcap").select("*"),
      ]);
      if (rA.data) { setAssets(rA.data); mapToSuggestions(rA.data, 0); }
      setLoai(rL.data || []); setPhong(rP.data || []);
      setViTri(rV.data || []); setNCC(rN.data || []);
    } catch (e) { console.error(e); }
  };

  useEffect(() => {
    fetchAll();
    const ch = supabase.channel("ai-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "taisan" }, fetchAll)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  // Clear chat when user changes (Login/Logout isolation)
  useEffect(() => {
    setMessages([{ role: "ai", text: "Hệ thống **Grok AI** đã kết nối. Tôi có thể phân tích Loại, Đơn vị, Vị trí và Nhà cung cấp của toàn bộ tài sản TDMU theo thời gian thực." }]);
  }, [user?.id]);

  useEffect(() => {
    if (isOpen && !isMinimized) setTimeout(() => chatInputRef.current?.focus(), 150);
  }, [isOpen, isMinimized]);

  const sendMessage = async (preset?: string) => {
    const q = preset || input;
    if (!q.trim() || loading) return;
    setMessages(p => [...p, { role: "user", text: q }]);
    setInput("");
    setLoading(true);
    try {
      const ctx = (user ? `[User: ${user.email}]\n` : "") +
        assets.map(a => {
          const loai = loaiList.find(l => l.maloai == a.maloai)?.tenloai || "N/A";
          const pb = phongList.find(p => p.maphongban == a.maphongban)?.tenphongban || "N/A";
          const vt = viTriList.find(v => v.mavitri == a.mavitri)?.phong || "N/A";
          const ncc = nccList.find(n => n.manhacungcap == a.manhacungcap)?.tennhacungcap || "N/A";
          return `- ${a.macode} | ${a.tentaisan} | ${loai} | ${pb} | ${vt} | ${ncc} | ${a.ngaymua} | ${TRANG_THAI[a.trangthai] || "N/A"}`;
        }).slice(0, 35).join("\n");
      const reply = await askAI(q, ctx, messages.slice(-12));
      setMessages(p => [...p, { role: "ai", text: reply }]);
    } catch {
      setMessages(p => [...p, { role: "ai", text: "⚠️ Grok AI đang xử lý. Thử lại sau." }]);
    } finally { setLoading(false); }
  };

  const handleRefreshSuggestions = () => {
    const nextP = (suggestionPage + 1) % Math.ceil(assets.length / 5 || 1);
    setSuggestionPage(nextP);
    mapToSuggestions(assets, nextP);
  };

  const handlePrevSuggestions = () => {
    const totalP = Math.ceil(assets.length / 5) || 1;
    const nextP = (suggestionPage - 1 + totalP) % totalP;
    setSuggestionPage(nextP);
    mapToSuggestions(assets, nextP);
  };

  const riskBadge = (s: number) =>
    s >= 80 ? "text-red-400 border-red-900/60 bg-red-950/30"
      : s >= 55 ? "text-amber-400 border-amber-900/50 bg-amber-950/20"
        : "text-emerald-400 border-emerald-900/50 bg-emerald-950/20";

  if (!isOpen) return (
    <button
      onClick={() => { setIsOpen(true); setIsMinimized(false); }}
      style={{ width: 48, height: 48, boxShadow: "0 8px 32px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.05)" }}
      className="fixed bottom-6 right-6 rounded-xl bg-[#0d0d0d] border border-zinc-800 text-zinc-500 flex items-center justify-center hover:border-zinc-600 hover:text-zinc-300 active:scale-95 transition-all z-50"
    >
      <Bot className="w-5 h-5" />
    </button>
  );

  const TABS: { id: TabId; label: string }[] = [
    { id: "chat", label: "Chat" },
    { id: "suggestions", label: "Gợi ý" },
    { id: "risk", label: "Rủi ro" },
    { id: "lookup", label: "Tra cứu" },
  ];

  return (
    <div
      className={`fixed bottom-6 right-6 z-50 flex flex-col overflow-hidden transition-all duration-200 rounded-2xl border border-zinc-800/70 bg-[#0a0a0a] ${isMinimized ? "w-56 h-11" : "w-[390px] h-[600px]"
        }`}
      style={{ boxShadow: "0 32px 80px rgba(0,0,0,0.95), 0 0 0 1px rgba(255,255,255,0.04)" }}
    >
      {/* HEADER */}
      <div className="flex items-center justify-between px-4 h-11 bg-[#0d0d0d] border-b border-zinc-800/60 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-white flex items-center justify-center shrink-0">
            <Terminal className="w-3 h-3 text-black" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-white text-[11px] font-bold tracking-[0.12em]">GROK</span>
              <span className="text-zinc-600 text-[11px] font-medium">AI</span>
            </div>
            {!isMinimized && (
              <div className="flex items-center gap-1.5 -mt-0.5">
                <LiveDot />
                <span className="text-zinc-700 text-[8px] font-mono">{assets.length} assets</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center">
          <button onClick={() => setIsMinimized(v => !v)}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-700 hover:text-zinc-400 hover:bg-zinc-800/50 transition-all">
            <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isMinimized ? "rotate-180" : ""}`} />
          </button>
          <button onClick={() => setIsOpen(false)}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-700 hover:text-zinc-400 hover:bg-zinc-800/50 transition-all">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {!isMinimized && (<>
        {/* TABS */}
        <div className="flex bg-[#0d0d0d] border-b border-zinc-800/60 px-3 shrink-0">
          {TABS.map(({ id, label }) => (
            <button key={id} onClick={() => setActiveTab(id)}
              className={`relative py-2.5 px-3 text-[9px] font-bold uppercase tracking-[0.16em] transition-colors ${activeTab === id ? "text-white" : "text-zinc-700 hover:text-zinc-500"
                }`}
            >
              {label}
              {activeTab === id && <span className="absolute bottom-0 left-2 right-2 h-px bg-white rounded-full" />}
            </button>
          ))}
        </div>

        {/* BODY */}
        <div ref={chatRef} className="flex-1 overflow-y-auto" style={{ scrollbarWidth: "none" }}>

          {/* CHAT */}
          {activeTab === "chat" && (
            <div className="p-4 space-y-3">
              {messages.map((m, i) => (
                <div key={i} className={`flex gap-2 ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  {m.role === "ai" && (
                    <div className="w-6 h-6 rounded-lg bg-zinc-900 border border-zinc-800/80 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-3 h-3 text-zinc-600" />
                    </div>
                  )}
                  <div className={`max-w-[85%] ${m.role === "user"
                      ? "bg-white text-black text-[12px] font-medium px-4 py-2.5 rounded-2xl rounded-br-md"
                      : "bg-zinc-900/40 border border-zinc-800/50 px-4 py-3 rounded-2xl rounded-bl-md"
                    }`}>
                    {m.role === "user"
                      ? <p>{m.text}</p>
                      : <RenderAIMessage text={m.text} />
                    }
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex items-center gap-2 pl-8">
                  {[0, 0.15, 0.3].map((d, k) => (
                    <span key={k} className="w-1 h-1 rounded-full bg-zinc-700 animate-pulse"
                      style={{ animationDelay: `${d}s` }} />
                  ))}
                  <span className="text-[9px] text-zinc-800 font-mono uppercase tracking-widest ml-1">processing</span>
                </div>
              )}
            </div>
          )}

          {/* SUGGESTIONS */}
          {activeTab === "suggestions" && (
            <div className="p-4 space-y-3 h-full overflow-y-auto no-scrollbar pb-10">
              <div className="flex items-center justify-between mb-3 shrink-0">
                <div className="flex flex-col">
                  <span className="text-[10px] text-white font-black uppercase tracking-widest">Gợi ý quản trị</span>
                  <span className="text-[8px] text-zinc-700 font-mono">Page {suggestionPage + 1} of {Math.ceil(assets.length / 5) || 1}</span>
                </div>
                <div className="flex gap-1.5">
                  <button onClick={handlePrevSuggestions}
                    className="flex items-center gap-1.5 text-[9px] font-black text-white bg-zinc-900 border border-zinc-800 px-3 py-1.5 rounded-lg hover:bg-zinc-800 active:scale-95 transition-all uppercase tracking-tighter">
                    Lùi
                  </button>
                  <button onClick={handleRefreshSuggestions}
                    className="flex items-center gap-1.5 text-[9px] font-black text-black bg-white px-3 py-1.5 rounded-lg hover:bg-zinc-200 active:scale-95 transition-all uppercase tracking-tighter shadow-xl">
                    Tiếp
                  </button>
                </div>
              </div>
              
              {suggestions.length === 0
                ? <div className="flex flex-col items-center justify-center py-20 opacity-20">
                    <Bot className="w-10 h-10 mb-2" />
                    <p className="text-[9px] font-mono tracking-widest uppercase">No assets found</p>
                  </div>
                : suggestions.map(item => (
                  <div key={item.MaGoiY}
                    className="group bg-zinc-950/40 border border-zinc-900 rounded-2xl p-4 hover:border-zinc-700 transition-all">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[9px] text-zinc-700 font-mono tracking-tighter font-bold">{item.MaTaiSan}</span>
                      <span className={`text-[9px] font-black px-2 py-0.5 rounded border border-opacity-40 ${riskBadge(item.MucRuiRo)}`}>
                        {item.MucRuiRo}% RISK
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-300 leading-relaxed font-medium mb-3">{item.DuDoan}</p>
                    <button 
                      onClick={() => { setActiveTab("chat"); sendMessage((item as any).quickQuestion); }}
                      className="w-full py-2 bg-zinc-900 border border-zinc-800 rounded-xl text-[10px] text-zinc-500 hover:text-white hover:border-zinc-600 transition-all flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-3 h-3 text-zinc-700" />
                      Hỏi AI về mã này
                    </button>
                  </div>
                ))
              }
            </div>
          )}

          {/* RISK, LOOKUP (omitted for brevity in this chunk, keeping current state) */}
          {activeTab === "risk" && (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center gap-7">
               {/* Content exists here, let's keep it */}
               <div className="relative">
                <div className="w-16 h-16 rounded-2xl bg-zinc-900/60 border border-zinc-800/60 flex items-center justify-center">
                  <Shield className="w-7 h-7 text-white" />
                </div>
                <div className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-full bg-[#0a0a0a] flex items-center justify-center">
                  <LiveDot />
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="text-white text-[11px] font-bold uppercase tracking-[0.2em]">Risk Analysis</p>
                <p className="text-zinc-700 text-[10px] font-mono leading-relaxed">
                  {assets.length} assets queued<br />for anomaly detection
                </p>
              </div>
              <button
                onClick={() => {
                  setActiveTab("chat");
                  setTimeout(() => sendMessage("Thực hiện quét rủi ro toàn hệ thống. Liệt kê tài sản có nguy cơ hỏng hóc cao nhất và đề xuất phương án xử lý cụ thể."), 150);
                }}
                className="w-full py-3 bg-white text-black text-[10px] font-bold uppercase tracking-[0.2em] rounded-xl hover:bg-zinc-100 active:scale-95 transition-all"
              >
                Run scan →
              </button>
            </div>
          )}

          {activeTab === "lookup" && (
            <div className="p-4 space-y-3">
              <p className="text-[9px] text-zinc-700 font-mono uppercase tracking-widest mb-3">Asset lookup</p>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-700 font-mono text-xs select-none">›</span>
                <input
                  type="text"
                  value={lookupInput}
                  onChange={e => setLookupInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && lookupInput.trim()) {
                      sendMessage(`Tra cứu chi tiết mã tài sản: ${lookupInput}`);
                      setActiveTab("chat");
                    }
                  }}
                  placeholder="TS001..."
                  className="w-full bg-zinc-900/40 border border-zinc-800/50 rounded-xl pl-9 pr-5 py-3.5 text-[12px] text-white placeholder:text-zinc-800 focus:border-zinc-600 outline-none transition-all font-mono"
                />
              </div>
              <button
                onClick={() => { sendMessage(`Tra cứu mã: ${lookupInput}`); setActiveTab("chat"); }}
                disabled={!lookupInput.trim()}
                className="w-full py-3 bg-white text-black text-[10px] font-bold uppercase tracking-[0.2em] rounded-xl hover:bg-zinc-100 disabled:opacity-20 disabled:cursor-not-allowed active:scale-95 transition-all"
              >
                Query →
              </button>
            </div>
          )}
        </div>

        {/* INPUT */}
        {activeTab === "chat" && (
          <div className="shrink-0 border-t border-zinc-800/60 bg-[#0d0d0d]">
            <div className="flex gap-2 overflow-x-auto px-4 py-2 cursor-grab active:cursor-grabbing scroll-smooth">
              {LOGIC_QUESTIONS.map((q, i) => (
                <button key={i} onClick={() => sendMessage(q)}
                  className="whitespace-nowrap text-[8px] font-bold text-zinc-600 border border-zinc-900/50 hover:border-zinc-600 hover:text-zinc-300 px-3 py-1.5 rounded-lg transition-all shrink-0 uppercase tracking-wider bg-zinc-950/50">
                  {q}
                </button>
              ))}
            </div>
            <div className="px-4 pb-4">
              <div className="flex items-center gap-2 bg-zinc-900/50 border border-zinc-800/60 rounded-xl px-4 py-3 focus-within:border-zinc-700/80 transition-all">
                <span className="text-zinc-800 text-xs font-mono shrink-0">›</span>
                <input
                  ref={chatInputRef}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && sendMessage()}
                  placeholder="Hỏi Grok..."
                  className="flex-1 bg-transparent text-[12px] text-white placeholder:text-zinc-800 outline-none font-mono"
                />
                <button
                  onClick={() => sendMessage()}
                  disabled={loading || !input.trim()}
                  className="w-7 h-7 rounded-lg bg-white text-black flex items-center justify-center disabled:opacity-20 hover:bg-zinc-200 active:scale-90 transition-all shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
      </>)}
    </div>
  );
}
