import {createSheets, SheetHost} from 'sheet-view/preact'

const sheets = createSheets()

// The select and date popups are rendered by the browser, not by the page, so
// the modal top layer does not apply to them: no portalling, no positioning code.
function BookingForm({close}: {close: () => void}) {
  const submit = (e: SubmitEvent): void => {
    e.preventDefault()
    close()
  }
  return (
    <form class="demo-form" onSubmit={submit}>
      <label>
        Email
        <input name="email" type="email" autocomplete="username" autofocus required />
      </label>
      <label>
        Password
        <input name="password" type="password" autocomplete="current-password" required />
      </label>
      <label class="demo-label">
        Country
        <select class="demo-input">
          <option value="th" selected>Thailand</option>
          <option value="vn">Vietnam</option>
          <option value="id">Indonesia</option>
          <option value="ph">Philippines</option>
        </select>
      </label>
      <label class="demo-label">
        Departure
        <input class="demo-input" type="date" />
      </label>
      <button class="demo-btn" type="submit">
        Book
      </button>
    </form>
  )
}

export function Demo() {
  return (
    <>
      <button
        class="demo-btn"
        onClick={() =>
          sheets.open({
            title: 'Book a trip',
            size: 'md',
            focusOnOpen: true,
            content: ({close}) => <BookingForm close={close} />,
          })
        }
      >
        Open a booking sheet
      </button>
      <SheetHost instance={sheets} />
    </>
  )
}
