import React, { useState } from "react";

interface Props {
  apiBase: string;
  onAuthenticated: (token: string) => void;
}

export const LoginScreen: React.FC<Props> = ({ apiBase, onAuthenticated }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("111111");
  const [password, setPassword] = useState("tibia");
  const [charName, setCharName] = useState("");
  const [vocation, setVocation] = useState("Knight");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/login" : "/api/register";
      const body =
        mode === "login"
          ? { username, password }
          : { username, password, name: charName, vocation };
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      onAuthenticated(data.token);
    } catch {
      setError("Could not reach Go Game Server (is it running on 127.0.0.1:8080?)");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-wrapper">
      <img
        src="/assets/tibia14-ui/images/skin/classic/client-dragon-logo-regular.png"
        alt="Tibia"
        style={{ height: 74, imageRendering: "pixelated" }}
      />
      <div className="tibia-dialog" style={{ width: 330 }}>
        <div className="tibia-window-title">
          <span className="tibia-window-title-left">
            <img className="ui-icon" src="/assets/tibia14-ui/images/skin/classic/icon-battlelist-knight.png" alt="" />
            Tibia Idle — Client 14
          </span>
          <span style={{ color: "#f0d040" }}>Go + PixiJS</span>
        </div>
        <form onSubmit={submit} className="tibia-window-body" style={{ display: "flex", flexDirection: "column", gap: 8, padding: 12 }}>
          <div style={{ display: "flex", gap: 4 }}>
            <button type="button" className={`tibia-btn ${mode === "login" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setMode("login")}>
              Login
            </button>
            <button type="button" className={`tibia-btn ${mode === "register" ? "active" : ""}`} style={{ flex: 1 }} onClick={() => setMode("register")}>
              Create Account
            </button>
          </div>

          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            Account:
            <input className="tibia-input" value={username} onChange={(e) => setUsername(e.target.value)} required />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
            Password:
            <input className="tibia-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>

          {mode === "register" && (
            <>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                Character Name:
                <input className="tibia-input" value={charName} onChange={(e) => setCharName(e.target.value)} required />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                Vocation:
                <select className="tibia-select" value={vocation} onChange={(e) => setVocation(e.target.value)}>
                  <option value="Knight">Knight</option>
                  <option value="Paladin">Paladin</option>
                  <option value="Sorcerer">Sorcerer</option>
                  <option value="Druid">Druid</option>
                </select>
              </label>
            </>
          )}

          {error && <div style={{ color: "#ff7070", fontSize: 10 }}>{error}</div>}

          <button type="submit" className="tibia-btn active" disabled={loading}>
            {loading ? "Connecting..." : mode === "login" ? "Enter Game" : "Create & Enter"}
          </button>

          <div style={{ fontSize: 10, color: "#aaa", textAlign: "center" }}>
            Demo account: <b>111111</b> / <b>tibia</b>
          </div>
        </form>
      </div>
    </div>
  );
};
