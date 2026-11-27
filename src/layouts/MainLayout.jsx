import Footer from '../components/Footer.jsx'
import Navbar from '../components/Navbar.jsx'

function MainLayout({ children, currentPage, setCurrentPage }) {
  return (
    <div className="bw-site min-h-screen">
      <Navbar currentPage={currentPage} setCurrentPage={setCurrentPage} />
      <main className="w-full">{children}</main>
      <Footer />
    </div>
  )
}

export default MainLayout
