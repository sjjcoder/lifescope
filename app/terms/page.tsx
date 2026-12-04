import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";

export default function TermsOfServicePage() {
  return (
    <>
      <Navbar />
      <main className="flex-1 pt-24 pb-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="glass-card p-5 sm:p-8">
            <h1 className="text-2xl font-bold mb-6">服務條款 (Terms of Service)</h1>
            
            <div className="space-y-6 text-base" style={{ color: "var(--text-secondary)" }}>
              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>1. 服務聲明</h2>
                <p className="leading-relaxed">
                  本平台（LifeScope）為開發者獨立建置、原始碼公開之技術專案。提供之所有試算工具、圖表與數據結果，均為基於數學模型與歷史數據之模擬運算，對使用者完全免費（無付費牆、無訂閱方案），且僅供使用者個人財務規劃與技術交流之參考。
                </p>
                <p className="leading-relaxed mt-3">
                  本站不向使用者收取任何費用，<strong>亦不放置廣告、聯盟推薦連結（包括券商開戶推薦）或任何第三方商業連結，不接受贊助或捐款</strong>。開發者不因使用者之任何使用行為，直接或間接自使用者或第三人獲得任何報酬。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>2. 免責聲明（重要）</h2>
                <p className="leading-relaxed">
                  本平台<strong>絕不提供任何特定金融商品之買賣建議、投資分析或推薦</strong>，亦不構成《證券投資信託及顧問法》所規範之任何形式投資顧問服務。所有運算結果均為基於使用者自行輸入之假設參數所做的數學模擬，不保證未來實際投資績效。投資市場具有風險，使用者應自行查證並承擔所有投資決策之最終結果與責任。
                </p>
              </section>

              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>3. 資料準確性</h2>
                <p className="leading-relaxed">
                  「複利試算」、「目標回推」、「1,000 種未來試算（蒙地卡羅模擬）」與「租屋或買房」等模型均存在簡化之假設條件（如：固定通膨率、以統計分佈近似市場報酬、忽略不預期支出、未計入房屋交易摩擦成本等），各分頁結果下方的說明（例如「這個試算怎麼算」）有更詳細的描述。真實世界之財務狀況更為複雜，包含稅務變更、法規修改與突發事件，平台之結果無法涵蓋所有變數，請勿將本平台結果作為唯一決策依據。
                </p>
              </section>
              
              <section>
                <h2 className="text-lg font-semibold mb-2" style={{ color: "var(--text-primary)" }}>4. 服務修改與終止</h2>
                <p className="leading-relaxed">
                  作為個人的原始碼公開作品，我們保留隨時修改、暫停或終止平台部分或全部功能之權利，且不需事前承擔通知義務。平台不保證服務之永久存續與伺服器之穩定性。
                </p>
              </section>
            </div>
            
            <div className="mt-8 pt-6 border-t border-dashed" style={{ borderColor: "var(--border-subtle)" }}>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                最後更新日期：2026年9月
              </p>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
